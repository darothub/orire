import "server-only";
import { auth } from "./auth";
import { prisma } from "@/lib/db/prisma";

/** Verified canonical account identity, independent of product availability. */
export async function requireCanonicalUser(): Promise<{ userId: string; email: string } | null> {
  const session = await auth();
  const userId = session?.user?.id;
  const sessionEmail = session?.user?.email?.trim().toLowerCase();
  if (!userId || !sessionEmail) return null;
  const user = await prisma.user.findUnique({
    where: { id: userId }, select: { email: true, emailVerified: true },
  });
  const email = user?.email?.trim().toLowerCase();
  if (!user?.emailVerified || !email || email !== sessionEmail) return null;
  return { userId, email };
}
