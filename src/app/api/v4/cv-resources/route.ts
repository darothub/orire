import { applyCvEdit, isCvEdit } from "@/lib/v4/structuredCvEdit";
import { expectedActorMatches } from "@/shared/requestActor";
import { NextResponse } from "next/server";
import { documents } from "@/composition/documents";
import { requireV4User, v4AiEnabled } from "@/lib/v4/access";
import { isCvContent, sameCvContent, isResourceRef, isRestoreDirection, type CvResourceRef, type CvResourceResult } from "@/lib/v4/cvResource";

export const runtime = "nodejs";
const send = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
const outcome = (result: CvResourceResult, success = 200) => result.ok ? send(result, success) : send(result, result.reason === "not-found" ? 404 : 409);
const invalid = () => send({ error: "Invalid CV resource request" }, 400);

export async function GET(request: Request) {
  const actor = await requireV4User();
  if (!actor || !expectedActorMatches(request, actor.userId)) return send({ error: "Not available" }, 403);
  const params = new URL(request.url).searchParams;
  const id = params.get("id");
  if (id !== null && (!id || id.length > 100)) return invalid();
  if (params.has("restore")) {
    if (!v4AiEnabled() || request.headers.get("x-orire-actor") !== actor.userId) return send({ error: "Not available" }, 403);
    const direction = params.get("restore");
    const expected = { id, updatedAt: params.get("version") };
    const active = params.get("active");
    if (!isRestoreDirection(direction) || !isResourceRef(expected) || active !== "true" && active !== "false") return invalid();
    const result = await documents.previewCvRestore(actor.userId, expected, direction, active === "true");
    return send(result, result.ok || result.reason === "no-history" ? 200 : result.reason === "not-found" ? 404 : 409);
  }
  if (params.get("history") === "true") {
    if (!id || request.headers.get("x-orire-actor") !== actor.userId) return send({ error: "Not available" }, 403);
    const revisionId = params.get("revisionId");
    const cursor = params.get("before");
    const savedAt = params.get("savedAt");
    if (savedAt !== null) {
      if (savedAt.length > 40 || !Number.isFinite(Date.parse(savedAt)) || revisionId || cursor) return invalid();
      const change = await documents.readDocumentRevisionAt(actor.userId, id, new Date(savedAt));
      return change ? send({ change }) : send({ error: "Not found" }, 404);
    }
    if (revisionId !== null && (!revisionId || revisionId.length > 100) || cursor !== null && (cursor.length > 40 || !Number.isFinite(Date.parse(cursor))) || revisionId && cursor) return invalid();
    if (revisionId) {
      const revision = await documents.readDocumentRevision(actor.userId, id, revisionId);
      return revision ? send({ revision }) : send({ error: "Not found" }, 404);
    }
    // A foreign or missing CV has the same response, with no revision disclosure.
    if (!await documents.readCvResource(actor.userId, id)) return send({ error: "Not found" }, 404);
    return send(await documents.listDocumentRevisions(actor.userId, id, cursor ? new Date(cursor) : undefined));
  }
  const resource = await documents.readCvResource(actor.userId, id ?? undefined);
  return id && !resource ? send({ ok: false, reason: "not-found" }, 404) : send({ resource });
}

async function body(request: Request, limit = 250000): Promise<Record<string, unknown> | null> {
  if (!request.headers.get("content-type")?.startsWith("application/json") ||
      Number(request.headers.get("content-length") || 0) > limit) return null;
  try {
    const reader = request.body?.getReader();
    if (!reader) return null;
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) { await reader.cancel(); return null; }
      chunks.push(value);
    }
    const v: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null;
  } catch { return null; }
}

export async function POST(request: Request) {
  const actor = await requireV4User();
  if (!actor || request.headers.get("x-orire-actor") !== actor.userId) return send({ error: "Not available" }, 403);
  const b = await body(request);
  if (!b || !isCvContent(b.content) || typeof b.title !== "string" || b.title.length > 300 ||
      (b.activate !== undefined && b.activate !== true) ||
      (b.activate && b.expectedActive !== null && !isResourceRef(b.expectedActive))) return invalid();
  return outcome(await documents.createCvResource(actor.userId, b.content, b.title,
    b.activate ? { expectedActive: b.expectedActive as CvResourceRef | null } : undefined), 201);
}

export async function PATCH(request: Request) {
  const actor = await requireV4User();
  if (!actor || request.headers.get("x-orire-actor") !== actor.userId) return send({ error: "Not available" }, 403);
  const params = new URL(request.url).searchParams;
  const scoped = params.get("scopedEdit") === "true";
  const linked = params.get("approvedEdit") === "true";
  const restoring = params.get("restore") === "true";
  if ((linked || restoring || scoped) && !v4AiEnabled()) return send({ error: "Not available" }, 403);
  const b = await body(request, linked ? 750000 : 250000);
  if (!b || (b.conversationId !== undefined && (typeof b.conversationId !== "string" || !b.conversationId || b.conversationId.length > 100))) return invalid();
  const conversationId = typeof b.conversationId === "string" ? b.conversationId : undefined;
  if (scoped) {
    if (linked || restoring || !isResourceRef(b.expected) || !isCvEdit(b.edit)) return invalid();
    const result = await documents.applyStructuredCvResourceEdit(actor.userId, b.expected, b.edit, conversationId);
    return result.ok ? send(result) : send(result, result.reason === "not-found" ? 404 :
      result.reason === "invalid" ? 400 : result.reason === "no-change" ? 422 : 409);
  }
  if (restoring) {
    if (linked || !isResourceRef(b.expected) || !isRestoreDirection(b.direction) ||
      typeof b.targetRevisionId !== "string" || !b.targetRevisionId || b.targetRevisionId.length > 100 || typeof b.linked !== "boolean") return invalid();
    return outcome(await documents.restoreCvResource(actor.userId, {
      expected: b.expected, direction: b.direction, targetRevisionId: b.targetRevisionId, linked: b.linked, conversationId,
    }));
  }
  if (linked) {
    if (b.expected !== null && !isResourceRef(b.expected) || !isCvContent(b.before) || !isCvContent(b.after)) return invalid();
    // Scoped approvals must exactly match the deterministic preview; a caller
    // cannot submit unrelated changes disguised as a one-item approval.
    if (b.edit !== undefined) {
      if (!isCvEdit(b.edit)) return invalid();
      const planned = applyCvEdit(b.before, b.edit);
      if (!planned.ok || !sameCvContent(planned.content, b.after)) return invalid();
    }
    const baseline = { data: b.baseline, template: b.before.template };
    if (b.baseline !== null && !isCvContent(baseline)) return invalid();
    return outcome(await documents.commitCopilotStudioEdit(actor.userId, {
      expected: b.expected, before: b.before, after: b.after,
      baseline: isCvContent(baseline) ? baseline.data : null, conversationId,
    }));
  }
  if (!isCvContent(b.content) || !isResourceRef(b.expected)) return invalid();
  return outcome(await documents.updateCvResource(actor.userId, b.expected, b.content, conversationId));
}

export async function PUT(request: Request) {
  const actor = await requireV4User();
  if (!actor || request.headers.get("x-orire-actor") !== actor.userId) return send({ error: "Not available" }, 403);
  const b = await body(request);
  if (!b || !isResourceRef(b.expected) || (b.expectedActive !== null && !isResourceRef(b.expectedActive))) return invalid();
  return outcome(await documents.activateCvResource(actor.userId, b.expected, b.expectedActive));
}
