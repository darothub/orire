import type { VerifiedActor } from "../contracts";

export interface IdentityPorts {
  currentSession(): Promise<{ userId: string | null; email: string | null } | null>;
  accountFor(userId: string): Promise<{ email: string | null; verified: boolean } | null>;
}

export type IdentityState =
  | { status: "unauthenticated" }
  | { status: "unverified"; userId: string; email: string }
  | { status: "verified"; userId: string; email: string };

function normalizeEmail(email: string | null | undefined): string {
  return email?.trim().toLowerCase() ?? "";
}

/** Resolve on every invocation; never accept identity from a caller's payload. */
export async function resolveIdentity(ports: IdentityPorts): Promise<IdentityState> {
  const session = await ports.currentSession();
  const userId = session?.userId;
  const sessionEmail = normalizeEmail(session?.email);
  if (!userId || !userId.trim() || !sessionEmail) return { status: "unauthenticated" };
  const account = await ports.accountFor(userId);
  const email = normalizeEmail(account?.email);
  if (!account || !email || email !== sessionEmail) return { status: "unauthenticated" };
  return { status: account.verified ? "verified" : "unverified", userId, email };
}

export async function resolveVerifiedActor(ports: IdentityPorts): Promise<VerifiedActor | null> {
  const state = await resolveIdentity(ports);
  return state.status === "verified" ? { userId: state.userId, email: state.email } : null;
}
