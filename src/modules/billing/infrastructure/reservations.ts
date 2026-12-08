import type { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { meterFor, periodFor, type Metric, type PlanId, type UsageReservation } from "../contracts";

class QuotaDenied extends Error {}

/** Each instance is stateless; the database, not a callback, owns refund dedupe. */
export function createReservationService(db: Pick<PrismaClient, "$transaction"> = prisma) {
  return {
    async reserve(userId: string, metric: Metric, plan: PlanId, id: string = randomUUID()): Promise<UsageReservation | null> {
      if (!id) throw new Error("Reservation ID is required.");
      const period = periodFor(plan, metric);
      const { cap } = meterFor(plan, metric);
      for (let attempt = 0; ; attempt++) {
        let collision = false;
        try {
          return await db.$transaction(async (tx) => {
            const existing = await tx.meterReservation.findUnique({ where: { id } });
            if (existing) {
              if (existing.userId !== userId || existing.metric !== metric || existing.plan !== plan) throw new Error("Reservation identity mismatch.");
              return existing.state === "charged" ? { id, userId, metric, period: existing.period, replayed: true } : null;
            }
            if (cap === 0) throw new QuotaDenied();
            try {
              await tx.meterReservation.create({ data: { id, userId, metric, plan, period } });
            } catch (error) {
              collision = (error as { code?: string })?.code === "P2002";
              throw error;
            }
            await tx.usageCounter.createMany({ data: [{ userId, metric, period, count: 0 }], skipDuplicates: true });
            const claim = await tx.usageCounter.updateMany({
              where: { userId, metric, period, ...(cap === null ? {} : { count: { lt: cap } }) },
              data: { count: { increment: 1 } },
            });
            if (claim.count !== 1) throw new QuotaDenied();
            return { id, userId, metric, period, replayed: false };
          });
        } catch (error) {
          if (error instanceof QuotaDenied) return null;
          // A competing insert has committed; retry once to read its stored result.
          if (collision && attempt === 0) continue;
          throw error;
        }
      }
    },
    async refund(userId: string, id: string): Promise<boolean> {
      return db.$transaction(async (tx) => {
        const reservation = await tx.meterReservation.findUnique({ where: { id } });
        if (!reservation || reservation.userId !== userId) return false;
        const claim = await tx.meterReservation.updateMany({
          where: { id, userId, state: "charged" }, data: { state: "refunded", refundedAt: new Date() },
        });
        if (claim.count !== 1) return false;
        const refunded = await tx.usageCounter.updateMany({
          where: { userId, metric: reservation.metric, period: reservation.period, count: { gt: 0 } },
          data: { count: { decrement: 1 } },
        });
        if (refunded.count !== 1) throw new Error("Reservation counter is missing or empty.");
        return true;
      });
    },
  };
}
