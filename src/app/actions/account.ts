/**
 * orire — account server actions.
 *
 * `deleteAccount` permanently removes the signed-in user and everything owned
 * by them. The Prisma schema cascades from `User` to documents, refine runs,
 * entitlement, usage counters, sessions, OAuth accounts and all single-use
 * tokens, so deleting the row is sufficient for the product data. Before that
 * we best-effort cancel any live Stripe subscription so we stop billing a
 * customer who is leaving.
 */

"use server";

import { eraseCurrentAccount } from "@/lib/auth/accountLifecycle";
import { identity } from "@/composition/identity";
import { prisma } from "@/lib/db/prisma";
import { cancelSubscriptionWithRetry, isStripeConfigured } from "@/lib/billing/stripe";
import { getEntitlementRow } from "@/lib/entitlement/entitlement";
import { logger } from "@/lib/obs/logger";

export interface DeleteAccountResult {
  ok?: true;
  error?: string;
}

export type ExportAccountResult = { ok: true; data: unknown } | { ok: false; error: string };

/**
 * GDPR data-portability export: gather everything orire holds about the
 * signed-in user into a single JSON structure the client downloads. Secrets are
 * deliberately excluded — password hash, OAuth access/refresh tokens, session
 * tokens and single-use email/reset tokens never leave the server. Dates
 * serialize to ISO via the caller's JSON.stringify.
 */
export async function exportAccountData(): Promise<ExportAccountResult> {
  const gate = await identity.requireCanonicalUser();
  if (!gate) return { ok: false, error: "Sign in with a verified email to export your account data." };
  const userId = gate.userId;

  const [user, accounts, entitlement, documents, refineRuns, exportEvents, usage, careerProfile, adviceRuns, cvVersions, applications, conversations] =
    await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, name: true, email: true, emailVerified: true, image: true, createdAt: true, activeDocumentId: true, factLedger: true },
      }),
      // OAuth links: provider identity only — never the stored tokens.
      prisma.account.findMany({ where: { userId }, select: { provider: true, type: true, providerAccountId: true } }),
      prisma.entitlement.findUnique({
        where: { userId },
        select: { plan: true, status: true, stripeCustomerId: true, stripeSubscriptionId: true, currentPeriodEnd: true, updatedAt: true },
      }),
      prisma.document.findMany({ where: { userId }, orderBy: { updatedAt: "desc" } }),
      prisma.refineRun.findMany({ where: { userId }, orderBy: { createdAt: "desc" } }),
      prisma.exportEvent.findMany({ where: { userId }, orderBy: { createdAt: "desc" } }),
      prisma.usageCounter.findMany({ where: { userId }, select: { metric: true, period: true, count: true } }),
      prisma.occCareerProfile.findUnique({ where: { userId } }),
      prisma.occAdviceRun.findMany({ where: { userId } }),
      prisma.occCvVersion.findMany({ where: { userId } }),
      prisma.occApplication.findMany({ where: { userId } }),
      prisma.occConversation.findMany({ where: { userId }, include: { messages: { orderBy: { sequence: "asc" } }, coachingSnapshots: true } }),
    ]);

  if (!user) return { ok: false, error: "Account not found." };

  return {
    ok: true,
    data: {
      format: "orire-account-export-v1",
      exportedAt: new Date().toISOString(),
      account: user,
      authProviders: accounts,
      plan: entitlement,
      usage,
      documents,
      refineRuns,
      exportEvents,
      careerData: { careerProfile, adviceRuns, cvVersions, applications, conversations },
    },
  };
}

/**
 * Permanently delete the signed-in user's account and all associated data.
 * Returns `{ ok: true }` on success; the caller is responsible for signing the
 * (now orphaned) session out afterwards.
 */
export async function deleteAccount(): Promise<DeleteAccountResult> {
  // Unverified current accounts may still exercise their right to deletion.
  const actor = await identity.sessionIdentity();
  if (actor.status === "unauthenticated") return { error: "You’re not signed in." };
  const { userId, email } = actor;

  // Cancel any active Stripe subscription so billing stops for a leaving
  // customer. We retry transient failures, but never block deletion — the
  // account must stay removable. On a persistent failure the subscription is
  // still live, so we log the billing identifiers at error level (they are
  // about to be deleted with the user) so the orphaned subscription can be
  // resolved. (A durable retry queue is a tracked follow-up.)
  if (isStripeConfigured()) {
    const row = await getEntitlementRow(userId);
    if (row?.stripeSubscriptionId) {
      const res = await cancelSubscriptionWithRetry(row.stripeSubscriptionId);
      if (!res.ok) {
        logger.error("billing.cancel_failed", {
          marker: "orphaned-subscription",
          userId,
          stripeSubscriptionId: row.stripeSubscriptionId,
          stripeCustomerId: row.stripeCustomerId ?? null,
          attempts: res.attempts,
          error: res.error,
        });
      }
    }
  }

  try {
    if (!await eraseCurrentAccount(userId, email)) return { error: "Your session is no longer current. Sign in again." };
    return { ok: true };
  } catch {
    return { error: "Could not delete your account." };
  }
}
