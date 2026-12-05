import type { VerifiedActor } from "../contracts";

export interface IdentityPorts {
  currentSession(): Promise<{ userId: string | null; email: string | null } | null>;
  accountFor(userId: string): Promise<{ email: string | null; verified: boolean } | null>;
}

function normalizeEmail(email: string | null | undefined): string {
  return email?.trim().toLowerCase() ?? "";
}

/** Resolve on every invocation; never accept identity from a caller's payload. */
export async function resolveVerifiedActor(ports: IdentityPorts): Promise<VerifiedActor | null> {
  const session = await ports.currentSession();
  const userId = session?.userId;
  const sessionEmail = normalizeEmail(session?.email);
  if (!userId || !userId.trim() || !sessionEmail) return null;
  const account = await ports.accountFor(userId);
  const email = normalizeEmail(account?.email);
  if (!account?.verified || !email || email !== sessionEmail) return null;
  return { userId, email };
}
