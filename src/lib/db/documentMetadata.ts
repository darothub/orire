import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { retrySerializable } from "@/lib/db/serializableRetry";

/** Fields that describe a saved CV without changing its content or template. */
export type DocumentMetadata = Pick<Prisma.DocumentUncheckedUpdateInput,
  "title" | "company" | "lastExportedAt" | "shareToken" | "sharedAt">;

/**
 * Write bookkeeping fields without moving `updatedAt`.
 *
 * `updatedAt` is the optimistic content revision that Studio autosave and Copilot approvals must
 * present. Prisma's `@updatedAt` stamps it on every write, so an export, a share or a rename would
 * make the open editor stale and each later save would be refused.
 */
export async function writeDocumentMetadata(
  tx: Prisma.TransactionClient, userId: string, id: string, data: DocumentMetadata,
): Promise<boolean> {
  const row = await tx.document.findUnique({ where: { id, userId }, select: { updatedAt: true } });
  if (!row) return false;
  await tx.document.update({ where: { id, userId }, data: { ...data, updatedAt: row.updatedAt } });
  return true;
}

/** The same write in its own transaction. A concurrent content save aborts and retries it. */
export function updateDocumentMetadata(userId: string, id: string, data: DocumentMetadata): Promise<boolean> {
  return retrySerializable(() => prisma.$transaction(tx => writeDocumentMetadata(tx, userId, id, data), {
    isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
  }));
}
