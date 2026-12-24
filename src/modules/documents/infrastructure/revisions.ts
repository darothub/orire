import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import type { CVData } from "@/lib/cv/schema";
import { patchCvField, type CvField } from "@/lib/occ/versionPatch";
import { documentTransaction, resolveActiveDocument } from "./activeDocument";

const REVISION_SUFFIX = " (OCC revision)";

export async function listRevisionSources(userId: string) {
  const rows = await prisma.document.findMany({
    where: { userId },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    take: 50,
    select: { id: true, title: true, company: true, template: true, data: true, updatedAt: true },
  });
  return rows.map(row => ({ ...row, updatedAt: row.updatedAt.toISOString() }));
}

export function approveRevision(userId: string, input: {
  sourceId: string;
  expectedUpdatedAt: string;
  field: CvField;
  expectedText: string;
  replacement: string;
}) {
  return documentTransaction(async tx => {
    const source = await tx.document.findUnique({ where: { id: input.sourceId, userId } });
    if (!source) return { error: "Source CV not found", status: 404 } as const;
    if (source.updatedAt.toISOString() !== input.expectedUpdatedAt) {
      return { error: "This CV has changed since you opened it. Reload before saving.", status: 409 } as const;
    }

    const original = source.data as unknown as CVData;
    const revised = patchCvField(original, input.field, input.expectedText, input.replacement);
    if (!revised) return { error: "The original passage no longer matches. Reload and review again.", status: 409 } as const;

    // Pin the existing fallback only after approval validation. A rejected edit
    // must leave the active pointer, the source and the revision list untouched.
    const { document: active, pointer } = await resolveActiveDocument(tx, userId);
    if (active && pointer !== active.id) {
      await tx.user.update({ where: { id: userId }, data: { activeDocumentId: active.id } });
    }

    const saved = await tx.document.create({
      data: {
        userId,
        title: source.title + REVISION_SUFFIX,
        company: source.company,
        template: source.template,
        data: revised as unknown as Prisma.InputJsonValue,
        baseline: source.data as Prisma.InputJsonValue,
      },
      select: { id: true, updatedAt: true },
    });
    const record = await tx.occCvVersion.create({
      data: { userId, sourceDocumentId: source.id, documentId: saved.id, savedUpdatedAt: saved.updatedAt },
      select: { id: true },
    });
    return { id: saved.id, undoId: record.id } as const;
  });
}

export function undoRevision(userId: string, id: string) {
  return documentTransaction(async tx => {
    const record = await tx.occCvVersion.findUnique({ where: { id, userId } });
    if (!record) return { status: 404, error: "Version not found" } as const;
    const document = await tx.document.findUnique({ where: { id: record.documentId, userId } });
    const { document: active } = await resolveActiveDocument(tx, userId);
    // Sharing, exporting and renaming keep `updatedAt`, so check them by name: undo deletes the version.
    const used = !!document && (!!document.shareToken || !!document.lastExportedAt || !document.title.endsWith(REVISION_SUFFIX));
    if (!document || used || document.updatedAt.getTime() !== record.savedUpdatedAt.getTime() || active?.id === document.id) {
      return { status: 409, error: "Version changed or is active. Use the Library to manage it." } as const;
    }
    // Deleting the version also cascades its provenance row.
    await tx.document.delete({ where: { id: document.id, userId } });
    return { deleted: true } as const;
  });
}
