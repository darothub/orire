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
