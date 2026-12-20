import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { retrySerializable } from "@/lib/db/serializableRetry";
import type { OccApplicationInput } from "../contracts";
import { deleteApplicationWithWorkspaceJob } from "./workspaceJob";

const SELECT = {
  id: true, company: true, role: true, status: true, link: true, notes: true, documentId: true, updatedAt: true,
} as const;

export function listApplications(userId: string) {
  return prisma.occApplication.findMany({ where: { userId }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: 200, select: SELECT });
}

export function createApplication(userId: string, input: OccApplicationInput) {
  return retrySerializable(() => prisma.$transaction(async tx => {
    if (input.documentId && !await tx.document.findUnique({ where: { id: input.documentId, userId }, select: { id: true } })) {
      return { ok: false, reason: "document-not-found" } as const;
    }
    if (await tx.occApplication.count({ where: { userId } }) >= 200) return { ok: false, reason: "limit" } as const;
    const application = await tx.occApplication.create({ data: { userId, ...input }, select: SELECT });
    return { ok: true, application } as const;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
}

export async function updateApplication(userId: string, id: string, patch: { status?: string; company?: string; role?: string; notes?: string; link?: string | null }) {
  return (await prisma.occApplication.updateMany({ where: { id, userId }, data: patch })).count === 1;
}

export async function deleteApplication(userId: string, id: string) {
  return deleteApplicationWithWorkspaceJob(userId, id);
}
