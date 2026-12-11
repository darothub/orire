import type { PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { meterFor, periodFor, type PlanId } from "../contracts";

class RefineLimit extends Error {}

/** Only successful provider results call this; claim and debit commit together. */
export async function recordRefineSuccess(
  userId: string,
  plan: PlanId,
  runId: string,
  db: Pick<PrismaClient, "$transaction"> = prisma,
): Promise<boolean> {
  if (!userId || !runId) throw new Error("Refine accounting requires an actor and run ID.");
  const { cap } = meterFor(plan, "refine");
  if (cap === null) return true;
  const metric = "refine";
  const period = periodFor(plan, metric);
  try {
    return await db.$transaction(async (tx) => {
      const claim = await tx.consumedRefineRun.createMany({ data: [{ runId, userId }], skipDuplicates: true });
      if (claim.count === 0) {
        const existing = await tx.consumedRefineRun.findUnique({ where: { runId } });
        if (!existing || existing.userId !== userId) throw new Error("Refine run ownership mismatch.");
        return true;
      }
      await tx.usageCounter.createMany({ data: [{ userId, metric, period, count: 0 }], skipDuplicates: true });
      const debit = await tx.usageCounter.updateMany({
        where: { userId, metric, period, count: { lt: cap } },
        data: { count: { increment: 1 } },
      });
      if (debit.count !== 1) throw new RefineLimit();
      return true;
    });
  } catch (error) {
    if (error instanceof RefineLimit) return false;
    throw error;
  }
}
