import { createHash, randomBytes } from "crypto";
import { identityTransaction } from "./transaction";

/** How long an email-verification link stays valid. */
export const VERIFY_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

/** SHA-256 hex of a raw token — only the hash is ever stored. */
function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

/**
 * Issue a single-use email-verification token for a user. Any outstanding
 * tokens for the same user are revoked first (one live link at a time).
 * Returns the RAW token to email; the DB only keeps its hash.
 */
export async function createEmailVerificationToken(userId: string): Promise<string> {
  const raw = randomBytes(32).toString("base64url");
  await identityTransaction(async (tx) => {
    await tx.emailVerificationToken.deleteMany({ where: { userId } });
    await tx.emailVerificationToken.create({
      data: { userId, tokenHash: hashToken(raw), expiresAt: new Date(Date.now() + VERIFY_TOKEN_TTL_MS) },
    });
  });
  return raw;
}

/**
 * Validate and consume a raw verification token. On success marks the user's
 * email as verified, deletes the token (single use) and returns the userId.
 * Returns null when missing, expired or unknown.
 */
export async function consumeEmailVerificationToken(raw: string): Promise<string | null> {
  if (!raw) return null;
  return identityTransaction(async (tx) => {
    const record = await tx.emailVerificationToken.findUnique({ where: { tokenHash: hashToken(raw) } });
    if (!record) return null;
    const claimed = await tx.emailVerificationToken.deleteMany({ where: { id: record.id } });
    if (claimed.count !== 1 || record.expiresAt.getTime() <= Date.now()) return null;
    await tx.user.update({ where: { id: record.userId }, data: { emailVerified: new Date() } });
    return record.userId;
  });
}
