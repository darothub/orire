import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { retrySerializable } from "@/lib/db/serializableRetry";

export function documentTransaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return retrySerializable(() => prisma.$transaction(work, {
    isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
  }));
}

export async function resolveActiveDocument(db: Prisma.TransactionClient, userId: string) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { activeDocumentId: true } });
  if (!user) return { document: null, pointer: null };
  const pointer = user.activeDocumentId;
  if (pointer) {
    const owned = await db.document.findUnique({ where: { id: pointer, userId } });
    if (owned) return { document: owned, pointer };
  }
  const latest = await db.document.findFirst({ where: { userId }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }] });
  return { document: latest, pointer };
}
