import { NextResponse } from "next/server";
import { applications } from "@/composition/applications";
import { requireV4User } from "@/lib/v4/access";
import { validateApplicationInput } from "@/lib/occ/applicationSave";

export const runtime = "nodejs";

const send = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

/** The signed-in user's application board (never other users'). */
export async function GET() {
  const access = await requireV4User();
  if (!access) return send({ error: "Not available" }, 403);
  return send({ applications: await applications.listApplications(access.userId) });
}

export async function POST(request: Request) {
  const access = await requireV4User();
  if (!access) return send({ error: "Not available" }, 403);
  let raw: unknown;
  try { raw = await request.json(); } catch { return send({ error: "Invalid JSON" }, 400); }
  const data = validateApplicationInput(raw);
  if (!data) return send({ error: "A company name is required." }, 400);
  const result = await applications.createApplication(access.userId, data);
  if (!result.ok) return result.reason === "limit"
    ? send({ error: "You've reached the application limit (200)." }, 409)
    : send({ error: "CV not found" }, 404);
  return send({ application: result.application }, 201);
}
