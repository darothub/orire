import { isDeepStrictEqual } from "node:util";
import type { Prisma } from "@prisma/client";
import type { RestoreDirection } from "@/lib/v4/cvResource";
import { prisma } from "@/lib/db/prisma";

type SnapshotRow = { id: string; data: Prisma.JsonValue; template: string; updatedAt: Date };
type Source = "studio" | "copilot";
export const nextVersion = (row: SnapshotRow) => new Date(Math.max(Date.now(), row.updatedAt.getTime() + 1));

/** Compare persisted JSON, not in-memory object identity or JSON key ordering. */
export async function appendDocumentRevision(tx: Prisma.TransactionClient, userId: string, before: SnapshotRow, after: SnapshotRow, source: Source, conversationId?: string, restore?: { direction: RestoreDirection; targetRevisionId: string }) {
  const prior = (before.data ?? {}) as Record<string, unknown>;
  const next = (after.data ?? {}) as Record<string, unknown>;
  const changedSections = [...new Set([...Object.keys(prior), ...Object.keys(next)])].filter(key => !isDeepStrictEqual(prior[key], next[key])).sort();
  if (before.template !== after.template) changedSections.push("template");
  if (!changedSections.length) return;
  const conversation = conversationId && await tx.occConversation.findUnique({ where: { id: conversationId, userId }, select: { id: true } });
  await tx.documentRevision.create({ data: {
    documentId: before.id, conversationId: conversation ? conversation.id : null, source,
    ...(restore ? { operation: restore.direction, targetRevisionId: restore.targetRevisionId } : {}),
    before: { data: before.data, template: before.template } as Prisma.InputJsonObject,
    after: { data: after.data, template: after.template } as Prisma.InputJsonObject,
    changedSections, fromUpdatedAt: before.updatedAt, toUpdatedAt: after.updatedAt,
  } });
}

const metadata = { id: true, documentId: true, conversationId: true, source: true, operation: true, targetRevisionId: true, changedSections: true, fromUpdatedAt: true, toUpdatedAt: true, createdAt: true } as const;

export async function listDocumentRevisions(userId: string, documentId: string, before?: Date) {
  const rows = await prisma.documentRevision.findMany({
    where: { documentId, document: { userId }, ...(before ? { toUpdatedAt: { lt: before } } : {}) },
    orderBy: { toUpdatedAt: "desc" }, take: 26, select: metadata,
  });
  const revisions = rows.slice(0, 25);
  return { revisions, nextCursor: rows.length > 25 ? revisions[24].toUpdatedAt.toISOString() : null };
}

/** The change that produced one saved version. Names it by time, because the client knows the version it saved. */
export function readDocumentRevisionAt(userId: string, documentId: string, savedAt: Date) {
  return prisma.documentRevision.findFirst({ where: { toUpdatedAt: savedAt, documentId, document: { userId } }, select: { before: true, after: true } });
}

export function readDocumentRevision(userId: string, documentId: string, revisionId: string) {
  return prisma.documentRevision.findFirst({ where: { id: revisionId, documentId, document: { userId } } });
}
