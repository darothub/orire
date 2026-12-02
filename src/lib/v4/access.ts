import "server-only";
import { notFound } from "next/navigation";
import { requireCanonicalUser } from "@/lib/auth/canonicalUser";
import { occFeatureEnabled } from "@/lib/occ/access";
import { getPlanId } from "@/lib/entitlement/entitlement";
import { v4EmailAllowed, v4RolloutMode } from "./flags";

/** Strict V4-only gate. Never inherit Classic OCC access. */
export async function requireV4User(): Promise<{ userId: string } | null> {
  const mode = v4RolloutMode();
  if (mode === "off") return null;
  const user = await requireCanonicalUser();
  if (!user) return null;
  return v4EmailAllowed(user.email, process.env.ORIRE_V4_BETA_EMAILS, mode) ? { userId: user.userId } : null;
}

export const v4AiEnabled = () => occFeatureEnabled();

export async function requireV4Access(): Promise<void> {
  if (!(await requireV4User())) notFound();
}

/** Career-only OCC services require strict V4 authorization. */
export async function requireV4Career(): Promise<{ userId: string } | null> {
  if (!v4AiEnabled()) return null;
  const user = await requireV4User();
  if (!user) return null;
  return (await getPlanId(user.userId)) === "career" ? user : null;
}

export const v4Metadata = (title: string) => ({
  title: `${title} (v4) | Orire`,
  robots: { index: false, follow: false },
});
