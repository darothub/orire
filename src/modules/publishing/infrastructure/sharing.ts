import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { retrySerializable } from "@/lib/db/serializableRetry";
import { newShareToken } from "@/lib/share/token";

/** Share state is scoped to the owner; concurrent enables converge on one token. */
export function enableShare(userId: string, id: string) {
  return retrySerializable(() => prisma.$transaction(async tx => {
    const owned = await tx.document.findUnique({ where: { id, userId }, select: { shareToken: true } });
    if (!owned) return { ok: false, reason: "not-found" } as const;
    if (owned.shareToken) return { ok: true, token: owned.shareToken } as const;
    const token = newShareToken();
    await tx.document.update({ where: { id, userId }, data: { shareToken: token, sharedAt: new Date() } });
    return { ok: true, token } as const;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
}

export async function revokeShare(userId: string, id: string) {
  const result = await prisma.document.updateMany({ where: { id, userId }, data: { shareToken: null, sharedAt: null } });
  return { ok: result.count === 1 };
}

export async function stampExport(userId: string, id: string) {
  const result = await prisma.document.updateMany({ where: { id, userId }, data: { lastExportedAt: new Date() } });
  return { ok: result.count === 1 };
}
