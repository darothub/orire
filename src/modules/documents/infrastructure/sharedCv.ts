import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import type { CVData } from "@/lib/cv/schema";
import { isCvContent, sameCvContent, type CvContent, type CvResource, type CvResourceRef, type CvResourceResult, type RestoreDirection, type RevisionPreviewResult } from "@/lib/v4/cvResource";
import { restoreSelectedChanges } from "@/lib/v4/revisionSelection";
import { revisionTarget } from "@/lib/v4/revisionStack";
import { appendDocumentRevision, nextVersion } from "./documentHistory";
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
export function updateCvResource(userId: string, expected: CvResourceRef, content: CvContent, conversationId?: string): Promise<CvResourceResult> {
  return documentTransaction(async tx => {
    const row = await tx.document.findUnique({ where: { id: expected.id, userId }, select });
    if (!row) return missing;
    if (!matches(row, expected)) return conflict;
    const updated = await tx.document.update({
      where: { id: row.id, userId },
      data: { data: content.data as unknown as Prisma.InputJsonValue, template: content.template, updatedAt: nextVersion(row) },
      select,
    });
    await appendDocumentRevision(tx, userId, row, updated, "copilot", conversationId);
    return { ok: true, resource: resource(updated) };
  });
}

/** Commit an approved linked edit, preserving any pending Studio changes first. */
export function commitCopilotStudioEdit(userId: string, input: {
  expected: CvResourceRef | null; before: CvContent; after: CvContent;
  baseline: CVData | null; conversationId?: string;
}): Promise<CvResourceResult> {
  return documentTransaction(async tx => {
    const { document: active, pointer } = await resolveActiveDocument(tx, userId);
    if (!matches(active, input.expected)) return conflict;
    const json = (cv: CVData) => cv as unknown as Prisma.InputJsonValue;
    const baseline = input.baseline === null ? Prisma.DbNull : json(input.baseline);
    const before = { data: json(input.before.data), template: input.before.template, baseline };
    let row: Row;
    if (!active) {
      row = await tx.document.create({ data: { userId, title: input.before.data.basics.fullName || "Untitled CV", ...before }, select });
    } else {
      row = active;
      if (!sameCvContent(resource(row), input.before)) {
        row = await tx.document.update({ where: { id: row.id, userId }, data: { ...before, updatedAt: nextVersion(row) }, select });
        await appendDocumentRevision(tx, userId, active, row, "studio");
      }
    }
    const updated = await tx.document.update({
      where: { id: row.id, userId }, select,
      data: {
        data: json(input.after.data), template: input.after.template,
        baseline: input.baseline ? json(input.baseline) : sameCvContent(input.before, { ...input.after, template: input.before.template }) ? Prisma.DbNull : json(input.before.data),
        updatedAt: nextVersion(row),
      },
    });
    await appendDocumentRevision(tx, userId, row, updated, "copilot", input.conversationId);
    if (pointer !== updated.id) await tx.user.update({ where: { id: userId }, data: { activeDocumentId: updated.id } });
    return { ok: true, resource: resource(updated) };
  });
}

/**
 * Replay lightweight journal metadata (not CV snapshots). A new edit clears
 * redo; undo/redo append audit events and move the logical cursor. Resolve
 * only the selected snapshot, then prove it matches the current CV exactly.
 */
async function resolveRestore(tx: Prisma.TransactionClient, userId: string, expected: CvResourceRef,
  direction: RestoreDirection, linked: boolean): Promise<RevisionPreviewResult> {
  const row = await tx.document.findUnique({ where: { id: expected.id, userId }, select });
  if (!row) return missing;
  if (!matches(row, expected)) return conflict;
  if (linked && !matches((await resolveActiveDocument(tx, userId)).document, expected)) return conflict;
  const events = await tx.documentRevision.findMany({
    where: { documentId: row.id }, orderBy: { toUpdatedAt: "asc" },
    select: { id: true, operation: true, targetRevisionId: true },
  });
  const result = revisionTarget(events, direction);
  if (!result.ok) return result;
  const target = await tx.documentRevision.findFirst({ where: { id: result.id, documentId: row.id, operation: { in: ["edit", "restore"] } } });
  if (!target || !isCvContent(target.before) || !isCvContent(target.after)) return conflict;
  const before = direction === "undo" ? target.after : target.before;
  const after = direction === "undo" ? target.before : target.after;
  if (!sameCvContent(resource(row), before) || sameCvContent(before, after)) return conflict;
  return { ok: true, preview: { direction, expected, targetRevisionId: target.id, source: target.source,
    createdAt: target.createdAt.toISOString(), before, after } };
}

export function previewCvRestore(userId: string, expected: CvResourceRef, direction: RestoreDirection, linked: boolean) {
  return documentTransaction(tx => resolveRestore(tx, userId, expected, direction, linked));
}

/** The client supplies only the approved target and expected version, never restored content. */
export function restoreCvResource(userId: string, input: { expected: CvResourceRef; direction: RestoreDirection; targetRevisionId: string; linked: boolean; conversationId?: string }): Promise<CvResourceResult> {
  return documentTransaction(async tx => {
    const planned = await resolveRestore(tx, userId, input.expected, input.direction, input.linked);
    if (!planned.ok) return planned.reason === "not-found" ? missing : conflict;
    if (planned.preview.targetRevisionId !== input.targetRevisionId) return conflict;
    const row = await tx.document.findUniqueOrThrow({ where: { id: input.expected.id, userId }, select });
    const after = planned.preview.after;
    const updated = await tx.document.update({
      where: { id: row.id, userId }, select,
      data: { data: after.data as unknown as Prisma.InputJsonValue, template: after.template, updatedAt: nextVersion(row) },
    });
    await appendDocumentRevision(tx, userId, row, updated, "copilot", input.conversationId,
      { direction: input.direction, targetRevisionId: input.targetRevisionId });
    return { ok: true, resource: resource(updated) };
  });
}

/** Restore only the selected changes from an immutable owned revision. Recompute
 * the inverse patch from the journal inside the same optimistic transaction. */
export function restoreCvSelection(userId: string, input: {
  expected: CvResourceRef; targetRevisionId: string; selection: number[];
  linked: boolean; source: "studio" | "copilot"; conversationId?: string;
}): Promise<CvResourceResult> {
  return documentTransaction(async tx => {
    const row = await tx.document.findUnique({ where: { id: input.expected.id, userId }, select });
    if (!row) return missing;
    if (!matches(row, input.expected)) return conflict;
    if (input.linked && !matches((await resolveActiveDocument(tx, userId)).document, input.expected)) return conflict;
    if (input.source === "studio" && !input.linked) return conflict;
    const target = await tx.documentRevision.findFirst({ where: { id: input.targetRevisionId, documentId: row.id } });
    if (!target || !isCvContent(target.before) || !isCvContent(target.after)) return conflict;
    const after = restoreSelectedChanges(target.before, target.after, resource(row), input.selection);
    if (!after) return conflict;
    const updated = await tx.document.update({
      where: { id: row.id, userId }, select,
      data: { data: after.data as unknown as Prisma.InputJsonValue, template: after.template, updatedAt: nextVersion(row) },
    });
    await appendDocumentRevision(tx, userId, row, updated, input.source, input.source === "copilot" ? input.conversationId : undefined,
      { direction: "restore", targetRevisionId: target.id });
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
