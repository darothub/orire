import { createHash, randomBytes } from "crypto";
import { prisma } from "@/lib/db/prisma";

/** How long a reset link stays valid. */
export const RESET_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour

/** SHA-256 hex of a raw token — only the hash is ever stored. */
function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

/**
 * Issue a single-use reset token for a user. Any outstanding tokens for the
 * same user are revoked first (one live link at a time). Returns the RAW token
 * to email; the DB only keeps its hash.
 */
export async function createPasswordResetToken(userId: string): Promise<string> {
  const raw = randomBytes(32).toString("base64url");
  await prisma.passwordResetToken.deleteMany({ where: { userId } });
  await prisma.passwordResetToken.create({
    data: {
      userId,
      tokenHash: hashToken(raw),
      expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
    },
  });
  return raw;
}

/** Atomically claim a valid reset token and update the credential.
 * A failed credential write rolls back the claim; concurrent losers cannot reset.
 */
export async function resetPasswordWithToken(raw: string, passwordHash: string): Promise<boolean> {
  if (!raw) return false;
  return prisma.$transaction(async (tx) => {
    const record = await tx.passwordResetToken.findUnique({ where: { tokenHash: hashToken(raw) } });
    if (!record) return false;
    const claimed = await tx.passwordResetToken.deleteMany({ where: { id: record.id, expiresAt: { gt: new Date() } } });
    if (claimed.count !== 1) return false;
    await tx.user.update({ where: { id: record.userId }, data: { passwordHash } });
    return true;
  });
}
