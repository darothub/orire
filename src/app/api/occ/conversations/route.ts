import { expectedActorMatches } from "@/shared/requestActor";
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { isSerializableAbort, retrySerializable } from "@/lib/db/serializableRetry";
import { requireV4Career } from "@/lib/v4/access";
import { isConversationCreateKey, turnTime, validateOccConversationSave } from "@/lib/occ/conversationSave";
import { HISTORY_PAGE_SIZE, historyBoundary, historyCursor } from "@/lib/v4/copilotHistory";
import { Prisma } from "@prisma/client";

export const runtime = "nodejs";
const send = (body: unknown, status = 200) => NextResponse.json(body, {
  status, headers: { "Cache-Control": "private, no-store" },
});

/** Only user-owned transcript metadata; never return other users' conversations. */
export async function GET(request: Request) {
  const access = await requireV4Career();
  if (!access || !expectedActorMatches(request, access.userId)) return send({ error: "Not available" }, 403);
  const cursor = new URL(request.url).searchParams.get("cursor");
  const boundary = cursor === null ? {} : historyBoundary(cursor);
  if (!boundary) return send({ error: "Invalid history cursor" }, 400);
  const rows = await prisma.occConversation.findMany({
    where: { userId: access.userId, ...boundary },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }], take: HISTORY_PAGE_SIZE + 1,
    select: { id: true, title: true, primaryAgent: true, usedAgents: true, updatedAt: true, createdAt: true },
  });
  const conversations = rows.slice(0, HISTORY_PAGE_SIZE);
  const nextCursor = rows.length > HISTORY_PAGE_SIZE ? historyCursor(conversations[HISTORY_PAGE_SIZE - 1]) : null;
  return send({ conversations, nextCursor });
}

/** The transcript, plus (v4) a reference to the CV version and the job description the chat used. A turn may carry the wording that was suggested or decided, never a whole CV. */
export async function POST(request: Request) {
  const access = await requireV4Career();
  if (!access || !expectedActorMatches(request, access.userId)) return send({ error: "Not available" }, 403);
  if (Number(request.headers.get("content-length") || "0") > 80000)
    return send({ error: "Request too large" }, 413);
  const rawText = await request.text();
  if (rawText.length > 80000) return send({ error: "Request too large" }, 413);
  let raw: unknown;
  try { raw = JSON.parse(rawText); } catch { return send({ error: "Invalid JSON" }, 400); }
  const data = validateOccConversationSave(raw);
  if (!data) return send({ error: "Invalid conversation" }, 400);
  const appendHash = data.appendKey ? createHash("sha256").update(JSON.stringify(data)).digest("hex") : null;
  try {
    // Serialization failures abort the whole transaction. Re-evaluate the
    // owned context, receipts and optimistic version on every safe replay.
    const conversation = await retrySerializable(() => prisma.$transaction(async tx => {
      // A reference to someone else's document must never be stored: keep it only if it is theirs.
      const ownedDoc = data.context?.cvDocumentId
        ? await tx.document.findFirst({ where: { id: data.context.cvDocumentId, userId: access.userId }, select: { id: true } })
        : null;
      const sourceJob = data.context?.workspaceJobRef
        ? await tx.workspaceJob.findFirst({ where: { id: data.context.workspaceJobRef.id, userId: access.userId }, select: { id: true } })
        : null;
      const contextData = data.context
        ? {
            cvDocumentId: ownedDoc?.id ?? null, jobDescription: data.context.jobDescription,
            workspaceJobId: sourceJob?.id ?? null,
            workspaceJobRevision: sourceJob ? data.context.workspaceJobRef?.updatedAt ?? null : null,
            composerMode: data.resume?.composerMode ?? null, historyStart: data.resume?.historyStart ?? null,
            draftMissing: !!data.resume?.draftMissing || !!data.context.cvDocumentId && !ownedDoc,
            temporaryJob: !!data.resume?.temporaryJob,
          }
        : {};
      if (data.id) {
        const existing = await tx.occConversation.findFirst({
          where: { id: data.id, userId: access.userId },
          select: {
            id: true, updatedAt: true,
            messages: {
              orderBy: { sequence: data.appendFrom === undefined ? "asc" : "desc" },
              take: data.appendFrom === undefined ? 101 : 1,
              select: { sequence: true, sender: true, text: true },
            },
            _count: { select: { coachingSnapshots: true } },
          },
        });
        if (!existing) return null;
        if (data.appendKey) {
          const receipt = await tx.occConversationAppendReceipt.findUnique({
            where: { conversationId_key: { conversationId: existing.id, key: data.appendKey } },
          });
          if (receipt) {
            // An exact replay is safe only while its acknowledged version is
            // still current. Never grant another writer's newer version.
            return receipt.requestHash === appendHash && receipt.savedAt.getTime() === existing.updatedAt.getTime()
              ? { id: existing.id, updatedAt: receipt.savedAt, replayed: true } : "version-conflict" as const;
          }
        }
        if (data.expectedUpdatedAt !== existing.updatedAt.toISOString()) return "version-conflict" as const;
        let offset: number;
        let additions = data.turns;
        if (data.appendFrom !== undefined) {
          // A delta must start immediately after the last stored sequence.
          // This also guards context-only updates with an empty delta.
          offset = (existing.messages[0]?.sequence ?? -1) + 1;
          if (offset !== data.appendFrom) return "version-conflict" as const;
        } else {
          // A legacy full replacement cannot represent a longer chat. Never
          // let an older client silently overwrite its saved tail.
          if (existing.messages.length > 100 || existing.messages.reduce((n, m) => n + m.text.length, 0) > 60000)
            return "version-conflict" as const;
          const prefix = existing.messages.every((m, i) => m.sequence === i && data.turns[i]?.role === m.sender && data.turns[i]?.text === m.text);
          if (existing._count.coachingSnapshots && !prefix) return "snapshot-conflict" as const;
          if (!prefix) await tx.occMessage.deleteMany({ where: { conversationId: existing.id } });
          offset = prefix ? existing.messages.length : 0;
          additions = data.turns.slice(offset);
        }
        const updated = await tx.occConversation.update({
          where: { id: existing.id },
          data: { title: data.title, primaryAgent: data.primaryAgent, usedAgents: data.usedAgents, ...contextData,
            updatedAt: new Date(Math.max(Date.now(), existing.updatedAt.getTime() + 1)) },
          select: { id: true, updatedAt: true },
        });
        if (additions.length) await tx.occMessage.createMany({ data: additions.map((t, i) => ({
          conversationId: existing.id, sender: t.role, text: t.text, createdAt: turnTime(t), ...(t.record ? { record: t.record } : {}),
          sequence: offset + i, agentId: t.role === "OCC" ? data.primaryAgent : null,
        })) });
        if (data.appendKey && appendHash) await tx.occConversationAppendReceipt.create({
          data: { conversationId: existing.id, key: data.appendKey, requestHash: appendHash, savedAt: updated.updatedAt },
        });
        return updated;
      }
      if (data.createKey) {
        const receipt = await tx.occConversationCreateKey.findUnique({
          where: { userId_key: { userId: access.userId, key: data.createKey } },
        });
        if (receipt) {
          if (!receipt.conversationId) return null;
          const prior = await tx.occConversation.findFirst({
            where: { id: receipt.conversationId, userId: access.userId },
            include: { messages: { orderBy: { sequence: "asc" } } },
          });
          if (!prior) return null;
          const same = prior.title === data.title && prior.primaryAgent === data.primaryAgent &&
            JSON.stringify(prior.usedAgents) === JSON.stringify(data.usedAgents) &&
            (!data.context || (prior.cvDocumentId === ownedDoc?.id || (!prior.cvDocumentId && !ownedDoc)) && prior.jobDescription === data.context.jobDescription && prior.workspaceJobId === contextData.workspaceJobId && prior.workspaceJobRevision === contextData.workspaceJobRevision) &&
            (!data.resume || prior.composerMode === data.resume.composerMode &&
              prior.historyStart === data.resume.historyStart && prior.draftMissing === contextData.draftMissing &&
              prior.temporaryJob === data.resume.temporaryJob) &&
            prior.messages.length === data.turns.length &&
            prior.messages.every((m, i) => m.sequence === i && m.sender === data.turns[i]?.role && m.text === data.turns[i]?.text);
          return same ? { id: prior.id, updatedAt: prior.updatedAt, replayed: true } : "version-conflict" as const;
        }
      }
      const created = await tx.occConversation.create({
        data: { userId: access.userId, title: data.title, primaryAgent: data.primaryAgent,
          usedAgents: data.usedAgents, ...contextData,
          messages: { create: data.turns.map((t, i) => ({
            sender: t.role, text: t.text, sequence: i, createdAt: turnTime(t), ...(t.record ? { record: t.record } : {}),
            agentId: t.role === "OCC" ? data.primaryAgent : null,
          })) },
        }, select: { id: true, updatedAt: true },
      });
      if (data.createKey) await tx.occConversationCreateKey.create({ data: { userId: access.userId, key: data.createKey, conversationId: created.id } });
      return created;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
    if (!conversation) return send({ error: "Conversation not found" }, 404);
    if (conversation === "version-conflict") return send({ error: "Conversation changed in another session. Reload before saving.", code: "version-conflict" }, 409);
    if (conversation === "snapshot-conflict") return send({ error: "This conversation contains saved coaching results. Start a new conversation or explicitly delete its coaching history before rewriting it." }, 409);
    return send({ id: conversation.id, updatedAt: conversation.updatedAt.toISOString(), saved: true }, data.id || "replayed" in conversation ? 200 : 201);
  } catch (error) {
    const aborted = isSerializableAbort(error);
    if ((data.createKey || data.appendKey) && (aborted || error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) return send({ error: "Save is being resolved. Retry the same request." }, 503);
    // A first save has no version to reload. Exhausted retries are a
    // transient failure, not proof that the conversation changed.
    if (aborted && data.id) return send({ error: "Concurrent conversation change. Reload before saving.", code: "version-conflict" }, 409);
    return send({ error: "Could not save the conversation" }, 503);
  }
}

/** Cancel a first save whose response was lost, even if creation never committed. */
export async function DELETE(request: Request) {
  const access = await requireV4Career();
  if (!access || !expectedActorMatches(request, access.userId)) return send({ error: "Not available" }, 403);
  const key = new URL(request.url).searchParams.get("createKey");
  if (!isConversationCreateKey(key)) return send({ error: "Invalid creation key" }, 400);
  try {
    const id = await retrySerializable(() => prisma.$transaction(async tx => {
      const receipt = await tx.occConversationCreateKey.upsert({
        where: { userId_key: { userId: access.userId, key } },
        create: { userId: access.userId, key }, update: {},
      });
      if (receipt.conversationId) await tx.occConversation.deleteMany({ where: { userId: access.userId, id: receipt.conversationId } });
      return receipt.conversationId;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
    return send({ deleted: true, id });
  } catch { return send({ error: "Could not confirm deletion. Retry." }, 503); }
}
