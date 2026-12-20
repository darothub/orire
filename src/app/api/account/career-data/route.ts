import { NextResponse } from "next/server";
import { identity } from "@/composition/identity";
import { applications as applicationService } from "@/composition/applications";
import { prisma } from "@/lib/db/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const send = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

/** Historical data, not a product capability. Never consult AI or plan flags. */
export async function GET() {
  const actor = await identity.requireCanonicalUser();
  if (!actor) return send({ error: "Sign in with a verified email." }, 403);
  const { userId } = actor;
  const [profile, advice, conversations, versions, applications, workspaceJob] = await Promise.all([
    prisma.occCareerProfile.findUnique({ where: { userId } }),
    prisma.occAdviceRun.findMany({ where: { userId }, orderBy: { createdAt: "desc" } }),
    prisma.occConversation.findMany({ where: { userId }, orderBy: { updatedAt: "desc" },
      include: { messages: { orderBy: { sequence: "asc" } }, coachingSnapshots: { orderBy: { messageSequence: "asc" } } } }),
    prisma.occCvVersion.findMany({ where: { userId }, orderBy: { createdAt: "desc" } }),
    prisma.occApplication.findMany({ where: { userId }, orderBy: { updatedAt: "desc" } }),
    prisma.workspaceJob.findUnique({ where: { userId } }),
  ]);
  return send({ profile, advice, conversations, versions, applications, workspaceJob });
}

/** Delete only the explicitly named owned record. No CV/document deletion here. */
export async function DELETE(request: Request) {
  const actor = await identity.requireCanonicalUser();
  if (!actor) return send({ error: "Sign in with a verified email." }, 403);
  const { userId } = actor;
  const url = new URL(request.url);
  const kind = url.searchParams.get("kind");
  const id = url.searchParams.get("id");
  if (kind === "profile") {
    if (id !== null) return send({ error: "Invalid record." }, 400);
    await prisma.occCareerProfile.deleteMany({ where: { userId } });
    return send({ deleted: true });
  }
  if (!id || id.length > 100) return send({ error: "Invalid record." }, 400);
  let count: number;
  switch (kind) {
    case "advice":
      count = (await prisma.occAdviceRun.deleteMany({ where: { id, userId } })).count;
      break;
    case "conversation":
      count = (await prisma.occConversation.deleteMany({ where: { id, userId } })).count;
      break;
    case "snapshot":
      count = (await prisma.occCoachingSnapshot.deleteMany({ where: { id, conversation: { userId } } })).count;
      break;
    case "application":
      count = await applicationService.deleteApplication(userId, id) ? 1 : 0;
      break;
    case "workspace-job":
      count = (await prisma.workspaceJob.deleteMany({ where: { id, userId } })).count;
      break;
    default:
      return send({ error: "Invalid record type." }, 400);
  }
  return count ? send({ deleted: true }) : send({ error: "Not found" }, 404);
}
