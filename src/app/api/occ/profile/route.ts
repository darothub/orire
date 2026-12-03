import { NextResponse } from "next/server";
import { identity } from "@/composition/identity";
import { prisma } from "@/lib/db/prisma";

export const runtime = "nodejs";
const send = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
export async function GET() {
  const access = await identity.requireCanonicalUser();
  if (!access) return send({ error: "Not available" }, 403);
  const profile = await prisma.occCareerProfile.findUnique({ where: { userId: access.userId } });
  return send({ profile });
}
export async function DELETE() {
  const access = await identity.requireCanonicalUser();
  if (!access) return send({ error: "Not available" }, 403);
  await prisma.occCareerProfile.deleteMany({ where: { userId: access.userId } });
  return send({ deleted: true });
}
