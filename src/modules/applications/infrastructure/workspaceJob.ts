import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { retrySerializable } from "@/lib/db/serializableRetry";
import { sameWorkspaceJob, sameWorkspaceJobRef, type WorkspaceJob, type WorkspaceJobContent, type WorkspaceJobRef, type WorkspaceJobResult } from "../contracts";

const select = { id: true, description: true, applicationId: true, updatedAt: true } as const;
type Row = Prisma.WorkspaceJobGetPayload<{ select: typeof select }>;
const toJob = (row: Row): WorkspaceJob => ({ ...row, updatedAt: row.updatedAt.toISOString() });
const transaction = <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) =>
  retrySerializable(() => prisma.$transaction(work, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));

export async function readWorkspaceJob(userId: string): Promise<WorkspaceJob | null> {
  const row = await prisma.workspaceJob.findUnique({ where: { userId }, select });
  return row ? toJob(row) : null;
}

export async function saveWorkspaceJob(userId: string, expected: WorkspaceJobRef | null, content: WorkspaceJobContent): Promise<WorkspaceJobResult> {
  try {
    return await transaction<WorkspaceJobResult>(async tx => {
      const row = await tx.workspaceJob.findUnique({ where: { userId }, select });
      const current = row ? toJob(row) : null;
      if (!sameWorkspaceJobRef(current, expected)) return { ok: false, reason: "conflict" };
      if (content.applicationId && !await tx.occApplication.findUnique({ where: { id: content.applicationId, userId }, select: { id: true } }))
        return { ok: false, reason: "application-not-found" };
      if (current && sameWorkspaceJob(current, content)) return { ok: true, job: current };
      const saved = row
        ? await tx.workspaceJob.update({ where: { id: row.id, userId }, data: { ...content, updatedAt: new Date(Math.max(Date.now(), row.updatedAt.getTime() + 1)) }, select })
        : await tx.workspaceJob.create({ data: { userId, ...content }, select });
      return { ok: true, job: toJob(saved) };
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { ok: false, reason: "conflict" };
    throw error;
  }
}

/** Deleting a tracker entry detaches it, preserves the job and advances its revision. */
export function deleteApplicationWithWorkspaceJob(userId: string, id: string) {
  return transaction(async tx => {
    const linked = await tx.workspaceJob.findFirst({ where: { userId, applicationId: id }, select });
    if (linked) await tx.workspaceJob.update({ where: { id: linked.id, userId }, data: { applicationId: null, updatedAt: new Date(Math.max(Date.now(), linked.updatedAt.getTime() + 1)) } });
    return (await tx.occApplication.deleteMany({ where: { userId, id } })).count === 1;
  });
}
