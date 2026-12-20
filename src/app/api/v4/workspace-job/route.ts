import { expectedActorMatches } from "@/shared/requestActor";
import { NextResponse } from "next/server";
import { applications } from "@/composition/applications";
import { requireV4User } from "@/lib/v4/access";
import { isWorkspaceJobRef, normalizeWorkspaceJob } from "@/modules/applications/contracts";

export const runtime = "nodejs";
const send = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET(request: Request) {
  const actor = await requireV4User();
  if (!actor || !expectedActorMatches(request, actor.userId)) return send({ error: "Not available" }, 403);
  const [job, list] = await Promise.all([applications.readWorkspaceJob(actor.userId), applications.listApplications(actor.userId)]);
  return send({ job, applications: list.map(({ id, company, role, status, documentId }) => ({ id, company, role, status, documentId })) });
}

export async function PUT(request: Request) {
  const actor = await requireV4User();
  if (!actor || request.headers.get("x-orire-actor") !== actor.userId) return send({ error: "Not available" }, 403);
  if (!request.headers.get("content-type")?.startsWith("application/json") ||
      Number(request.headers.get("content-length") || 0) > 100000) return send({ error: "Invalid workspace job" }, 400);
  let body: Record<string, unknown>;
  try {
    const reader = request.body?.getReader();
    if (!reader) throw new Error("Missing body");
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 100000) { await reader.cancel(); return send({ error: "Job description is too large" }, 413); }
      chunks.push(value);
    }
    const raw: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Invalid body");
    body = raw as Record<string, unknown>;
  } catch { return send({ error: "Invalid workspace job" }, 400); }
  const content = normalizeWorkspaceJob(body.content);
  if (!content || (body.expected !== null && !isWorkspaceJobRef(body.expected))) return send({ error: "Invalid workspace job" }, 400);
  const result = await applications.saveWorkspaceJob(actor.userId, body.expected, content);
  return send(result, result.ok ? 200 : result.reason === "conflict" ? 409 : 404);
}
