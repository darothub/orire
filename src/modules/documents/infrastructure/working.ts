import type { Prisma } from "@prisma/client";
import type { CVData } from "@/lib/cv/schema";
import { documentTransaction, resolveActiveDocument } from "./activeDocument";

export function saveWorking(userId: string, input: {
  data: CVData;
  template: string;
  baseline: CVData | null;
  title?: string;
}): Promise<string> {
  return documentTransaction(async (tx) => {
    const { document: active, pointer } = await resolveActiveDocument(tx, userId);
    const title = input.title?.trim() || active?.title || input.data.basics.fullName || "Untitled CV";
    const content = {
      title,
      template: input.template,
      data: input.data as unknown as Prisma.InputJsonValue,
      baseline: (input.baseline ?? undefined) as unknown as Prisma.InputJsonValue | undefined,
    };
    const where = active ? { id: active.id, userId } : null;
    const saved = where
      ? await tx.document.update({ where, data: content, select: { id: true } })
      : await tx.document.create({ data: { userId, ...content }, select: { id: true } });
    if (pointer !== saved.id) {
      await tx.user.update({ where: { id: userId }, data: { activeDocumentId: saved.id } });
    }
    return saved.id;
  });
}

export function loadWorking(userId: string) {
  return documentTransaction(async (tx) => {
    const { document } = await resolveActiveDocument(tx, userId);
    if (!document) return null;
    return {
      id: document.id,
      title: document.title,
      template: document.template,
      data: document.data as unknown as CVData,
      baseline: (document.baseline ?? null) as unknown as CVData | null,
      updatedAt: document.updatedAt.toISOString(),
    };
  });
}
