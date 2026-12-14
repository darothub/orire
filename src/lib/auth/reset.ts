import { createHash, randomBytes } from "crypto";
import { identityTransaction } from "./transaction";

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
  await identityTransaction(async (tx) => {
    await tx.passwordResetToken.deleteMany({ where: { userId } });
    await tx.passwordResetToken.create({
      data: { userId, tokenHash: hashToken(raw), expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS) },
    });
  });
  return raw;
}

/** Consume the link and change credentials in the same transaction. */
export async function resetPassword(raw: string, passwordHash: string): Promise<boolean> {
  if (!raw) return false;
  return identityTransaction(async (tx) => {
    const record = await tx.passwordResetToken.findUnique({ where: { tokenHash: hashToken(raw) } });
    if (!record) return false;
    const claimed = await tx.passwordResetToken.deleteMany({ where: { id: record.id } });
    if (claimed.count !== 1 || record.expiresAt.getTime() <= Date.now()) return false;
    await tx.user.update({ where: { id: record.userId }, data: { passwordHash, sessionVersion: { increment: 1 } } });
    // Revoke other recovery links issued before this credential change.
    await tx.passwordResetToken.deleteMany({ where: { userId: record.userId } });
    return true;
  });
}
