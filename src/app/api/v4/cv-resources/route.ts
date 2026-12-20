import { expectedActorMatches } from "@/shared/requestActor";
import { NextResponse } from "next/server";
import { documents } from "@/composition/documents";
import { requireV4User } from "@/lib/v4/access";
import { isCvContent, isResourceRef, type CvResourceRef, type CvResourceResult } from "@/lib/v4/cvResource";

export const runtime = "nodejs";
const send = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
const outcome = (result: CvResourceResult, success = 200) => result.ok ? send(result, success) : send(result, result.reason === "not-found" ? 404 : 409);
const invalid = () => send({ error: "Invalid CV resource request" }, 400);

export async function GET(request: Request) {
  const actor = await requireV4User();
  if (!actor || !expectedActorMatches(request, actor.userId)) return send({ error: "Not available" }, 403);
  const id = new URL(request.url).searchParams.get("id");
  if (id !== null && (!id || id.length > 100)) return invalid();
  const resource = await documents.readCvResource(actor.userId, id ?? undefined);
  return id && !resource ? send({ ok: false, reason: "not-found" }, 404) : send({ resource });
}

async function body(request: Request): Promise<Record<string, unknown> | null> {
  if (!request.headers.get("content-type")?.startsWith("application/json") ||
      Number(request.headers.get("content-length") || 0) > 250000) return null;
  try {
    const reader = request.body?.getReader();
    if (!reader) return null;
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 250000) { await reader.cancel(); return null; }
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
  const b = await body(request);
  if (!b || !isCvContent(b.content) || !isResourceRef(b.expected)) return invalid();
  return outcome(await documents.updateCvResource(actor.userId, b.expected, b.content));
}

export async function PUT(request: Request) {
  const actor = await requireV4User();
  if (!actor || request.headers.get("x-orire-actor") !== actor.userId) return send({ error: "Not available" }, 403);
  const b = await body(request);
  if (!b || !isResourceRef(b.expected) || (b.expectedActive !== null && !isResourceRef(b.expectedActive))) return invalid();
  return outcome(await documents.activateCvResource(actor.userId, b.expected, b.expectedActive));
}
