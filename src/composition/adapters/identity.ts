import "server-only";
import { auth } from "@/lib/auth/auth";
import { prisma } from "@/lib/db/prisma";
import type { IdentityPorts } from "@/modules/identity/server";

/** Only host wiring reads the session and identity-owned account fields. */
export const identityPorts: IdentityPorts = {
  async currentSession() {
    const session = await auth();
    return session ? { userId: session.user?.id ?? null, email: session.user?.email ?? null } : null;
  },
  async accountFor(userId) {
    const user = await prisma.user.findUnique({
      where: { id: userId }, select: { email: true, emailVerified: true },
    });
    return user ? { email: user.email, verified: Boolean(user.emailVerified) } : null;
  },
};

/** Classic browser fixtures have scoped rows but intentionally bypass verification.
 * Never bypass account existence or session/email matching. */
export const classicIdentityPorts: IdentityPorts = {
  currentSession: identityPorts.currentSession,
  async accountFor(userId) {
    const account = await identityPorts.accountFor(userId);
    if (!account) return null;
    const { isE2eBypassUser } = await import("@/lib/e2e/bypass");
    return { ...account, verified: account.verified || isE2eBypassUser(userId) };
  },
};
