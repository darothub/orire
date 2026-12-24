import type { Prisma } from "@prisma/client";
import { updateDocumentMetadata } from "@/lib/db/documentMetadata";
import { prisma } from "@/lib/db/prisma";
import type { CVData } from "@/lib/cv/schema";
import { documentTransaction } from "./activeDocument";

type DocRow = {
  id: string;
  title: string;
  company: string | null;
  template: string;
  data: unknown;
  baseline: unknown;
  lastExportedAt: Date | null;
  shareToken: string | null;
  createdAt: Date;
  updatedAt: Date;
};

function toVersion(doc: DocRow) {
  return {
    id: doc.id,
    title: doc.title,
    company: doc.company ?? null,
    template: doc.template,
    data: doc.data as CVData,
    baseline: (doc.baseline ?? null) as CVData | null,
    lastExportedAt: doc.lastExportedAt ? doc.lastExportedAt.toISOString() : null,
    shareToken: doc.shareToken ?? null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export async function listLibrary(userId: string) {
  return documentTransaction(async tx => {
    const docs = await tx.document.findMany({ where: { userId }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }] });
    const user = await tx.user.findUnique({ where: { id: userId }, select: { activeDocumentId: true } });
    const pointer = user?.activeDocumentId ?? null;
    return { versions: docs.map(toVersion), activeId: docs.some(doc => doc.id === pointer) ? pointer : null };
  });
}

export function createLibraryVersion(userId: string, input: {
  title: string;
  company?: string | null;
  template: string;
  data: CVData;
  baseline: CVData | null;
  exported?: boolean;
  makeActive?: boolean;
}): Promise<string> {
  return documentTransaction(async tx => {
    const created = await tx.document.create({
      data: {
        userId,
        title: input.title.trim() || input.data.basics.fullName || "Untitled version",
        company: input.company?.trim() || null,
        template: input.template,
        data: input.data as unknown as Prisma.InputJsonValue,
        baseline: (input.baseline ?? undefined) as unknown as Prisma.InputJsonValue | undefined,
        lastExportedAt: input.exported ? new Date() : null,
      },
      select: { id: true },
    });
    if (input.makeActive !== false) {
      await tx.user.update({ where: { id: userId }, data: { activeDocumentId: created.id } });
    }
    return created.id;
  });
}

export async function updateLibraryMetadata(userId: string, id: string, patch: { title?: string; company?: string | null }) {
  const data: { title?: string; company?: string | null } = {};
  if (patch.title !== undefined) data.title = patch.title.trim() || "Untitled version";
  if (patch.company !== undefined) data.company = patch.company?.trim() || null;
  if (Object.keys(data).length === 0) {
    return Boolean(await prisma.document.findUnique({ where: { id, userId }, select: { id: true } }));
  }
  return updateDocumentMetadata(userId, id, data);
}

export function duplicateLibraryVersion(userId: string, id: string): Promise<string | null> {
  return documentTransaction(async tx => {
    const source = await tx.document.findUnique({ where: { id, userId } });
    if (!source) return null;
    const copy = await tx.document.create({
      data: {
        userId,
        title: `${source.title} (copy)`,
        company: source.company,
        template: source.template,
        data: source.data as Prisma.InputJsonValue,
        baseline: (source.baseline ?? undefined) as Prisma.InputJsonValue | undefined,
      },
      select: { id: true },
    });
    return copy.id;
  });
}

export function deleteLibraryVersion(userId: string, id: string) {
  return documentTransaction(async tx => {
    const deleted = await tx.document.deleteMany({ where: { id, userId } });
    if (!deleted.count) return { ok: false, activeId: null };
    const owner = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { activeDocumentId: true } });
    if (owner.activeDocumentId !== id) return { ok: true, activeId: owner.activeDocumentId };
    const fallback = await tx.document.findFirst({
      where: { userId }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], select: { id: true },
    });
    const activeId = fallback?.id ?? null;
    await tx.user.update({ where: { id: userId }, data: { activeDocumentId: activeId } });
    return { ok: true, activeId };
  });
}

export function activateLibraryVersion(userId: string, id: string): Promise<boolean> {
  return documentTransaction(async tx => {
    // Take the same document-first lock order as deletion. A concurrent delete
    // must finish before this ownership check or wait for the pointer update.
    const [owned] = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Document" WHERE "id" = ${id} AND "userId" = ${userId} FOR UPDATE
    `;
    if (!owned) return false;
    await tx.user.update({ where: { id: userId }, data: { activeDocumentId: id } });
    return true;
  });
}
