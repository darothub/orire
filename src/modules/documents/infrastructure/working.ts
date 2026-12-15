import { Prisma } from "@prisma/client";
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

/** Browser autosave is bound to the exact document and version the editor loaded. */
export function saveBoundWorking(userId: string, input: {
  data: CVData; template: string; baseline: CVData | null;
  expected: { id: string; updatedAt: string } | null;
}) {
  return documentTransaction(async tx => {
    const { document: active, pointer } = await resolveActiveDocument(tx, userId);
    if (input.expected ? active?.id !== input.expected.id || active.updatedAt.toISOString() !== input.expected.updatedAt : active !== null) {
      return { ok: false, reason: "conflict" } as const;
    }
    const content = {
      title: active?.title || input.data.basics.fullName || "Untitled CV",
      template: input.template,
      data: input.data as unknown as Prisma.InputJsonValue,
      baseline: input.baseline === null ? Prisma.DbNull : input.baseline as unknown as Prisma.InputJsonValue,
    };
    const saved = active
      ? await tx.document.update({ where: { id: active.id, userId }, data: { ...content, updatedAt: new Date(Math.max(Date.now(), active.updatedAt.getTime() + 1)) }, select: { id: true, updatedAt: true } })
      : await tx.document.create({ data: { userId, ...content }, select: { id: true, updatedAt: true } });
    if (pointer !== saved.id) await tx.user.update({ where: { id: userId }, data: { activeDocumentId: saved.id } });
    return { ok: true, id: saved.id, updatedAt: saved.updatedAt.toISOString() } as const;
  });
}
