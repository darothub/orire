import { NextResponse } from "next/server";
import { documents } from "@/composition/documents";
import { requireV4User } from "@/lib/v4/access";
import { parseCvField } from "@/lib/occ/versionPatch";

export const runtime = "nodejs";
const send = (data: unknown, status = 200) => NextResponse.json(data, {
  status, headers: { "Cache-Control": "private, no-store" },
});

export async function GET() {
  const access = await requireV4User();
  if (!access) return send({ error: "Not available" }, 403);
  const library = await documents.listLibrary(access.userId);
  return send({ activeId: library.activeId, documents: library.versions.map(({ shareToken, lastExportedAt, id, title, company, template, data, updatedAt }) => ({ id, title, company, template, data, updatedAt, shared: !!shareToken, lastExportedAt })) });
}

export async function POST(request: Request) {
  const access = await requireV4User();
  if (!access) return send({ error: "Not available" }, 403);
  if (Number(request.headers.get("content-length") || "0") > 7000) return send({ error: "Request too large" }, 413);
  let raw: unknown;
  try { raw = await request.json(); } catch { return send({ error: "Invalid JSON" }, 400); }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return send({ error: "Invalid request" }, 400);
  const body = raw as Record<string, unknown>;
  const field = parseCvField(body.field);
  const { sourceId, expectedUpdatedAt, expectedText, replacement } = body;
  if (!field || typeof sourceId !== "string" || sourceId.length > 100 ||
      typeof expectedUpdatedAt !== "string" || !Number.isFinite(Date.parse(expectedUpdatedAt)) ||
      typeof expectedText !== "string" || expectedText.length > 1500 ||
      typeof replacement !== "string" || replacement.length > 1500) return send({ error: "Invalid change" }, 400);

  try {
    const created = await documents.approveRevision(access.userId, { sourceId, expectedUpdatedAt, field, expectedText, replacement });
    if ("error" in created) return send({ error: created.error }, created.status);
    return send({ ...created, message: "New private CV version saved. Original CV and active editor remain unchanged." }, 201);
  } catch {
    return send({ error: "Could not save the version. Please retry after refreshing." }, 503);
  }
}
