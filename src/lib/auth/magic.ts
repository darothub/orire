import { createHash, randomBytes } from "crypto";
import { identityTransaction } from "./transaction";
import type { Prisma } from "@prisma/client";

/** How long a sign-in link stays valid. */
export const MAGIC_TOKEN_TTL_MS = 15 * 60 * 1000; // 15 minutes

/** SHA-256 hex of a raw token — only the hash is ever stored. */
function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

/**
 * Issue a single-use sign-in token for an email. Outstanding tokens for the
 * same address are revoked first (one live link at a time). Returns the RAW
 * token to email; the DB only keeps its hash.
 */
export async function createMagicLinkToken(email: string): Promise<string> {
  const raw = randomBytes(32).toString("base64url");
  await identityTransaction(async (tx) => {
    await tx.magicLinkToken.deleteMany({ where: { email } });
    await tx.magicLinkToken.create({
      data: { email, tokenHash: hashToken(raw), expiresAt: new Date(Date.now() + MAGIC_TOKEN_TTL_MS) },
    });
  });
  return raw;
}

/**
 * Validate and consume a raw token. Returns the email on success and deletes
 * the token (single use); null when missing, expired or unknown.
 */
export async function consumeMagicLinkToken(raw: string): Promise<string | null> {
  if (!raw) return null;
  return identityTransaction(tx => claimMagicLink(tx, raw));
}

async function claimMagicLink(tx: Prisma.TransactionClient, raw: string): Promise<string | null> {
  const record = await tx.magicLinkToken.findUnique({ where: { tokenHash: hashToken(raw) } });
  if (!record) return null;
  const claimed = await tx.magicLinkToken.deleteMany({ where: { id: record.id } });
  if (claimed.count !== 1 || record.expiresAt.getTime() <= Date.now()) return null;
  return record.email;
}

/** The token claim and identity creation/verification commit together. */
export async function exchangeMagicLink(raw: string) {
  if (!raw) return null;
  return identityTransaction(async tx => {
    const email = await claimMagicLink(tx, raw);
    if (!email) return null;
    const user = await tx.user.upsert({
      where: { email },
      create: { email, emailVerified: new Date() },
      update: {},
      select: { id: true, email: true, name: true, image: true, emailVerified: true },
    });
    if (!user.emailVerified) {
      await tx.user.update({ where: { id: user.id }, data: { emailVerified: new Date() } });
    }
    return { id: user.id, email: user.email, name: user.name, image: user.image };
  });
}
