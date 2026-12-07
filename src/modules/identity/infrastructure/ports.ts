import "server-only";
import { auth } from "@/lib/auth/auth";
import { prisma } from "@/lib/db/prisma";
import { E2E_USER_EMAIL, isE2eBypassUser } from "@/lib/e2e/bypass";
import type { IdentityPorts } from "../application/resolveVerifiedActor";

/** Synthetic accounts are available only to the existing Classic test composition. */
export function hostIdentityPorts(synthetic = false): IdentityPorts {
  return {
    async currentSession() {
      const session = await auth();
      return session ? { userId: session.user?.id ?? null, email: synthetic && isE2eBypassUser(session.user?.id) ? E2E_USER_EMAIL : session.user?.email ?? null } : null;
    },
    async accountFor(userId) {
      if (synthetic && isE2eBypassUser(userId)) return { email: E2E_USER_EMAIL, verified: true };
      const user = await prisma.user.findUnique({
        where: { id: userId }, select: { email: true, emailVerified: true },
      });
      return user ? { email: user.email, verified: Boolean(user.emailVerified) } : null;
    },
  };
}
