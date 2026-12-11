import { prisma } from "@/lib/db/prisma";
import type { SubscriptionSnapshot } from "../contracts";
import { processWebhookEvent } from "./webhookDedupe";

class ReconciliationConflict extends Error {}

/** Optimistic revision check prevents older fetches overwriting newer commits. */
export async function reconcileSubscription(
  eventId: string,
  type: string,
  customerId: string,
  load: (customerId: string) => Promise<SubscriptionSnapshot>,
): Promise<{ claimed: boolean }> {
  for (let attempt = 0; attempt < 4; attempt++) {
    if (await prisma.processedWebhookEvent.findUnique({ where: { id: eventId } })) return { claimed: false };
    const account = await prisma.entitlement.findUnique({ where: { stripeCustomerId: customerId } });
    if (!account) throw new Error("Billing customer is not linked yet; retry delivery.");
    const snapshot = await load(customerId);
    try {
      return await processWebhookEvent(eventId, type, async (tx) => {
        const changed = await tx.entitlement.updateMany({
          where: { userId: account.userId, stripeCustomerId: customerId, billingRevision: account.billingRevision },
          data: { ...snapshot, billingRevision: { increment: 1 } },
        });
        if (changed.count !== 1) throw new ReconciliationConflict();
      });
    } catch (error) {
      if (!(error instanceof ReconciliationConflict)) throw error;
      // Re-read ownership/revision and fetch fresh provider state before retrying.
    }
  }
  throw new Error("Billing reconciliation is busy; retry delivery.");
}
