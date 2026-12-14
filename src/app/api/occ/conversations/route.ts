import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireV4Career } from "@/lib/v4/access";
import { validateOccConversationSave } from "@/lib/occ/conversationSave";
import { Prisma } from "@prisma/client";

export const runtime = "nodejs";
const send = (body: unknown, status = 200) => NextResponse.json(body, {
  status, headers: { "Cache-Control": "private, no-store" },
});

/** Only user-owned transcript metadata; never return other users' conversations. */
export async function GET() {
  const access = await requireV4Career();
  if (!access) return send({ error: "Not available" }, 403);
  const conversations = await prisma.occConversation.findMany({
    where: { userId: access.userId },
    orderBy: { updatedAt: "desc" }, take: 50,
    select: { id: true, title: true, primaryAgent: true, usedAgents: true, updatedAt: true, createdAt: true },
  });
  return send({ conversations });
}

/** The transcript, plus (v4) a reference to the CV version and the job description the chat used. CV text is never stored here. */
export async function POST(request: Request) {
  const access = await requireV4Career();
  if (!access) return send({ error: "Not available" }, 403);
  if (Number(request.headers.get("content-length") || "0") > 80000)
    return send({ error: "Request too large" }, 413);
  const rawText = await request.text();
  if (rawText.length > 80000) return send({ error: "Request too large" }, 413);
  let raw: unknown;
  try { raw = JSON.parse(rawText); } catch { return send({ error: "Invalid JSON" }, 400); }
  const data = validateOccConversationSave(raw);
  if (!data) return send({ error: "Invalid conversation" }, 400);
  // A reference to someone else's document must never be stored: keep it only if it is theirs.
  const ownedDoc = data.context?.cvDocumentId
    ? await prisma.document.findFirst({ where: { id: data.context.cvDocumentId, userId: access.userId }, select: { id: true } })
    : null;
  const contextData = data.context
    ? { cvDocumentId: ownedDoc?.id ?? null, jobDescription: data.context.jobDescription }
    : {};
  try {
    const conversation = await prisma.$transaction(async tx => {
      if (data.id) {
        const existing = await tx.occConversation.findFirst({
          where: { id: data.id, userId: access.userId },
          select: { id: true, updatedAt: true, messages: { orderBy: { sequence: "asc" }, select: { sequence: true, sender: true, text: true } }, _count: { select: { coachingSnapshots: true } } },
        });
        if (!existing) return null;
        if (data.expectedUpdatedAt !== existing.updatedAt.toISOString()) return "version-conflict" as const;
        // Consented results are tied to message sequences. Preserve them only
        // on exact-prefix appends; never silently erase or relink them.
        const prefix = existing.messages.every((m, i) => m.sequence === i && data.turns[i]?.role === m.sender && data.turns[i]?.text === m.text);
        if (existing._count.coachingSnapshots && !prefix) return "snapshot-conflict" as const;
        const updated = await tx.occConversation.update({
          where: { id: existing.id },
          data: { title: data.title, primaryAgent: data.primaryAgent, usedAgents: data.usedAgents, ...contextData,
            updatedAt: new Date(Math.max(Date.now(), existing.updatedAt.getTime() + 1)) },
          select: { id: true, updatedAt: true },
        });
        if (!prefix) await tx.occMessage.deleteMany({ where: { conversationId: existing.id } });
        const offset = prefix ? existing.messages.length : 0;
        await tx.occMessage.createMany({ data: data.turns.slice(offset).map((t, i) => ({
          conversationId: existing.id, sender: t.role, text: t.text,
          sequence: offset + i, agentId: t.role === "OCC" ? data.primaryAgent : null,
        })) });
        return updated;
      }
      const created = await tx.occConversation.create({
        data: { userId: access.userId, title: data.title, primaryAgent: data.primaryAgent,
          usedAgents: data.usedAgents, ...contextData,
          messages: { create: data.turns.map((t, i) => ({
            sender: t.role, text: t.text, sequence: i,
            agentId: t.role === "OCC" ? data.primaryAgent : null,
          })) },
        }, select: { id: true, updatedAt: true },
      });
      return created;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (!conversation) return send({ error: "Conversation not found" }, 404);
    if (conversation === "version-conflict") return send({ error: "Conversation changed in another session. Reload before saving.", code: "version-conflict" }, 409);
    if (conversation === "snapshot-conflict") return send({ error: "This conversation contains saved coaching results. Start a new conversation or explicitly delete its coaching history before rewriting it." }, 409);
    return send({ id: conversation.id, updatedAt: conversation.updatedAt.toISOString(), saved: true }, data.id ? 200 : 201);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return send({ error: "Concurrent conversation change. Reload before saving.", code: "version-conflict" }, 409);
    return send({ error: "Could not save the conversation" }, 503);
  }
}
