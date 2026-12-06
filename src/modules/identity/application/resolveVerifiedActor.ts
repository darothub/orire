import type { AccountAccess, VerifiedActor } from "../contracts";

export interface IdentityPorts {
  currentSession(): Promise<{ userId: string | null; email: string | null } | null>;
  accountFor(userId: string): Promise<{ email: string | null; verified: boolean } | null>;
}

function normalizeEmail(email: string | null | undefined): string {
  return email?.trim().toLowerCase() ?? "";
}

/** Resolve current account state; never use a caller-selected identity. */
export async function resolveAccountAccess(ports: IdentityPorts): Promise<AccountAccess> {
  const session = await ports.currentSession();
  const userId = session?.userId;
  const sessionEmail = normalizeEmail(session?.email);
  if (!userId || !userId.trim() || !sessionEmail) return { state: "unauthenticated" };
  const account = await ports.accountFor(userId);
  const email = normalizeEmail(account?.email);
  if (!account || !email || email !== sessionEmail) return { state: "unauthenticated" };
  return { state: account.verified ? "verified" : "unverified", userId, email };
}

export async function resolveVerifiedActor(ports: IdentityPorts): Promise<VerifiedActor | null> {
  const access = await resolveAccountAccess(ports);
  return access.state === "verified" ? { userId: access.userId, email: access.email } : null;
}
