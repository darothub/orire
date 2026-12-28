import { expectedActorMatches } from "@/shared/requestActor";
import { NextResponse } from "next/server";
import { CHAT_WINDOW_HEADER, MESSAGE_PAGE_SIZE, messageBoundary, messagePage } from "@/lib/v4/copilotHistory";
import { prisma } from "@/lib/db/prisma";
import { requireV4Career } from "@/lib/v4/access";
import { parseChatRecord } from "@/lib/occ/chatRecord";
import { validateOccCoachingSnapshot } from "@/lib/occ/coachingSnapshot";

export const runtime = "nodejs";
const send = (body: unknown, status = 200) => NextResponse.json(body, {
  status, headers: { "Cache-Control": "private, no-store" },
});
/** An unreadable or outdated record is dropped. The message text always stays. */
function readable<T extends { record: unknown }>({ record, ...message }: T) {
  const parsed = record ? parseChatRecord(record) : null;
  return parsed ? { ...message, record: parsed } : message;
}
type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
  const access = await requireV4Career();
  if (!access || !expectedActorMatches(request, access.userId)) return send({ error: "Not available" }, 403);
  const { id } = await params;
  if (id.length > 100) return send({ error: "Not found" }, 404);
  const query = new URL(request.url).searchParams;
  const latest = request.headers.get(CHAT_WINDOW_HEADER) === "latest";
  if (query.has("before") || query.has("version")) {
    const boundary = messageBoundary(query.get("before"), query.get("version"));
    if (!boundary) return send({ error: "Invalid message cursor" }, 400);
    const earlier = await prisma.$transaction(tx => tx.occConversation.findFirst({
      where: { id, userId: access.userId },
      select: { updatedAt: true, messages: {
        where: { sequence: { lt: boundary.before } },
        orderBy: { sequence: "desc" }, take: MESSAGE_PAGE_SIZE + 1,
        select: { id: true, sender: true, text: true, sequence: true, createdAt: true, record: true },
      } },
    }), { isolationLevel: "RepeatableRead" });
    if (!earlier) return send({ error: "Not found" }, 404);
    if (earlier.updatedAt.getTime() !== boundary.updatedAt.getTime()) return send({ error: "Conversation changed in another session" }, 409);
    const page = messagePage(earlier.messages);
    return send({ messages: page.messages.map(readable), nextBefore: page.nextBefore });
  }
  const conversation = await prisma.$transaction(tx => tx.occConversation.findFirst({
    where: { id, userId: access.userId },
    select: { id: true, updatedAt: true, title: true, primaryAgent: true, usedAgents: true, cvDocumentId: true, jobDescription: true, workspaceJobId: true, workspaceJobRevision: true,
      composerMode: true, historyStart: true, draftMissing: true, temporaryJob: true,
      messages: { orderBy: { sequence: latest ? "desc" : "asc" }, ...(latest ? { take: MESSAGE_PAGE_SIZE + 1 } : {}), select: { id: true, sender: true, text: true, sequence: true, createdAt: true, record: true } },
      coachingSnapshots: { orderBy: { messageSequence: "asc" }, take: 40, select: { messageSequence: true, schemaVersion: true, kind: true, payload: true, consentedAt: true } },
    },
  }), { isolationLevel: "RepeatableRead" });
  if (!conversation) return send({ error: "Not found" }, 404);
  const snapshots = conversation.coachingSnapshots.flatMap(record => {
    if (record.schemaVersion !== 1) return [];
    const parsed = validateOccCoachingSnapshot(record.payload, true);
    return parsed && parsed.kind === record.kind
      ? [{ messageSequence: record.messageSequence, payload: parsed, consentedAt: record.consentedAt }]
      : [];
  });
  // The CV comes from the user's own library, and only if it still exists.
  const cv = conversation.cvDocumentId
    ? await prisma.document.findFirst({
        where: { id: conversation.cvDocumentId, userId: access.userId },
        select: { id: true, title: true, company: true, template: true, data: true, baseline: true, shareToken: true, updatedAt: true },
      })
    : null;
  const { cvDocumentId, jobDescription, workspaceJobId, workspaceJobRevision, ...rest } = conversation;
  const ownedJob = !conversation.temporaryJob && workspaceJobId && workspaceJobRevision
    ? await prisma.workspaceJob.findUnique({ where: { id: workspaceJobId, userId: access.userId }, select: { id: true, updatedAt: true, applicationId: true } })
    : null;
  const workspaceJobRef = ownedJob && workspaceJobRevision ? { id: ownedJob.id, updatedAt: workspaceJobRevision } : null;
  const workspaceApplicationId = ownedJob?.updatedAt.toISOString() === workspaceJobRevision ? ownedJob?.applicationId ?? null : null;
  const cvContext = cv ? (({ shareToken, ...fields }) => ({ ...fields, shared: !!shareToken, updatedAt: fields.updatedAt.toISOString() }))(cv) : null;
  const page = latest ? messagePage(rest.messages) : null;
  return send({
    conversation: { ...rest, messages: (page?.messages ?? rest.messages).map(readable), coachingSnapshots: snapshots },
    ...(page ? { window: { start: page.start, total: page.total, nextBefore: page.nextBefore } } : {}),
    context: { jobDescription, cvDocumentId, cv: cvContext, ...(workspaceJobRef ? { workspaceJobRef, workspaceApplicationId } : {}) },
  });
}

export async function DELETE(request: Request, { params }: Params) {
  const access = await requireV4Career();
  if (!access || !expectedActorMatches(request, access.userId)) return send({ error: "Not available" }, 403);
  const { id } = await params;
  if (id.length > 100) return send({ error: "Not found" }, 404);
  const result = await prisma.occConversation.deleteMany({ where: { id, userId: access.userId } });
  if (!result.count) return send({ error: "Not found" }, 404);
  return send({ deleted: true });
}
