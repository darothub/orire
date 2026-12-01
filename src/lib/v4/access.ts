import "server-only";
import { notFound } from "next/navigation";
import { auth } from "@/lib/auth/auth";
import { prisma } from "@/lib/db/prisma";
import { occFeatureEnabled } from "@/lib/occ/access";
import { getPlanId } from "@/lib/entitlement/entitlement";
import { requireOccAccess } from "@/lib/occ/requireAccess";
import { v4EmailAllowed, v4RolloutMode } from "./flags";

/** Strict V4-only gate. Never inherit Classic OCC access. */
export async function requireV4User(): Promise<{ userId: string } | null> {
  const mode = v4RolloutMode();
  if (mode === "off") return null;
  const session = await auth();
  const userId = session?.user?.id;
  const sessionEmail = session?.user?.email?.trim().toLowerCase();
  if (!userId || !sessionEmail) return null;
  const user = await prisma.user.findUnique({
    where: { id: userId }, select: { email: true, emailVerified: true },
  });
  const email = user?.email?.trim().toLowerCase();
  if (!user?.emailVerified || !email || email !== sessionEmail) return null;
  return v4EmailAllowed(email, process.env.ORIRE_V4_BETA_EMAILS, mode) ? { userId } : null;
}

/** Only for endpoints also used by the Classic OCC experience. */
export async function requireSharedOccUser(): Promise<{ userId: string } | null> {
  return (await requireV4User()) ?? (await requireOccAccess());
}

export const v4AiEnabled = () => occFeatureEnabled();

export async function requireV4Access(): Promise<void> {
  if (!(await requireV4User())) notFound();
}

/** Shared Career-only AI services retain Classic authorization. */
export async function requireV4Career(): Promise<{ userId: string } | null> {
  if (!v4AiEnabled()) return null;
  const user = await requireSharedOccUser();
  if (!user) return null;
  return (await getPlanId(user.userId)) === "career" ? user : null;
}

export const v4Metadata = (title: string) => ({
  title: `${title} (v4) | Orire`,
  robots: { index: false, follow: false },
});
