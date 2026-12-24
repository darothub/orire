import { Prisma } from "@prisma/client";
import { updateDocumentMetadata, writeDocumentMetadata } from "@/lib/db/documentMetadata";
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
    await writeDocumentMetadata(tx, userId, id, { shareToken: token, sharedAt: new Date() });
    return { ok: true, token } as const;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
}

export async function revokeShare(userId: string, id: string) {
  return { ok: await updateDocumentMetadata(userId, id, { shareToken: null, sharedAt: null }) };
}

export async function stampExport(userId: string, id: string) {
  return { ok: await updateDocumentMetadata(userId, id, { lastExportedAt: new Date() }) };
}
