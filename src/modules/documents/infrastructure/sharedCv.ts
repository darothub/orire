import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import type { CVData } from "@/lib/cv/schema";
import type { CvContent, CvResource, CvResourceRef, CvResourceResult } from "@/lib/v4/cvResource";
import { documentTransaction, resolveActiveDocument } from "./activeDocument";

const select = { id: true, title: true, company: true, template: true, data: true, baseline: true, shareToken: true, updatedAt: true } as const;
type Row = Prisma.DocumentGetPayload<{ select: typeof select }>;
function resource(row: Row): CvResource {
  const { shareToken, ...fields } = row;
  return { ...fields, shared: !!shareToken, data: row.data as unknown as CVData, baseline: row.baseline as unknown as CVData | null, updatedAt: row.updatedAt.toISOString() };
}
function matches(row: { id: string; updatedAt: Date } | null, expected: CvResourceRef | null) {
  return expected === null ? row === null : row?.id === expected.id && row.updatedAt.toISOString() === expected.updatedAt;
}
const conflict = { ok: false, reason: "conflict" } as const;
const missing = { ok: false, reason: "not-found" } as const;

export async function readCvResource(userId: string, id?: string): Promise<CvResource | null> {
  if (id) {
    const row = await prisma.document.findUnique({ where: { id, userId }, select });
    return row ? resource(row) : null;
  }
  return documentTransaction(async tx => {
    const { document } = await resolveActiveDocument(tx, userId);
    return document ? resource({ id: document.id, title: document.title, company: document.company, template: document.template, data: document.data, baseline: document.baseline, shareToken: document.shareToken, updatedAt: document.updatedAt }) : null;
  });
}

/** Update only the named owned revision. Never change activeDocumentId or metadata. */
export function updateCvResource(userId: string, expected: CvResourceRef, content: CvContent): Promise<CvResourceResult> {
  return documentTransaction(async tx => {
    const row = await tx.document.findUnique({ where: { id: expected.id, userId }, select });
    if (!row) return missing;
    if (!matches(row, expected)) return conflict;
    const updated = await tx.document.update({
      where: { id: row.id, userId },
      data: { data: content.data as unknown as Prisma.InputJsonValue, template: content.template, updatedAt: new Date(Math.max(Date.now(), row.updatedAt.getTime() + 1)) },
      select,
    });
    return { ok: true, resource: resource(updated) };
  });
}

/** Switch Studio to the selected saved resource, checking both revisions in one transaction. */
export function activateCvResource(userId: string, expected: CvResourceRef, expectedActive: CvResourceRef | null): Promise<CvResourceResult> {
  return documentTransaction(async tx => {
    const target = await tx.document.findUnique({ where: { id: expected.id, userId }, select });
    if (!target) return missing;
    if (!matches(target, expected)) return conflict;
    const { document: active } = await resolveActiveDocument(tx, userId);
    if (!matches(active, expectedActive)) return conflict;
    await tx.user.update({ where: { id: userId }, data: { activeDocumentId: target.id } });
    return { ok: true, resource: resource(target) };
  });
}

/** Save a private independent draft. Activation is an explicit, checked option. */
export function createCvResource(userId: string, content: CvContent, title: string, activate?: { expectedActive: CvResourceRef | null }): Promise<CvResourceResult> {
  return documentTransaction(async tx => {
    if (activate) {
      const { document: active } = await resolveActiveDocument(tx, userId);
      if (!matches(active, activate.expectedActive)) return conflict;
    }
    const row = await tx.document.create({
      data: { userId, title: title.trim() || content.data.basics.fullName || "Untitled CV", template: content.template, data: content.data as unknown as Prisma.InputJsonValue },
      select,
    });
    if (activate) await tx.user.update({ where: { id: userId }, data: { activeDocumentId: row.id } });
    return { ok: true, resource: resource(row) };
  });
}
