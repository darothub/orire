import { NextResponse } from "next/server";
import { documents } from "@/composition/documents";
import { requireV4User } from "@/lib/v4/access";

export const runtime = "nodejs";
const send = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

/** Undo deletes ONLY an untouched OCC-created version, never the source CV. */
export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireV4User();
  if (!access) return send({ error: "Not available" }, 403);
  const { id } = await context.params;
  if (!id || id.length > 100) return send({ error: "Invalid version" }, 400);
  try {
    const result = await documents.undoRevision(access.userId, id);
    return "error" in result ? send({ error: result.error }, result.status) : send(result);
  } catch {
    return send({ error: "Could not undo the saved version. Please refresh." }, 503);
  }
}
