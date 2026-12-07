import "server-only";
import { claimCoachStep, consume, getPlanId, getUsed, refund, releaseCoachStep, reserveUsage } from "@/lib/entitlement/entitlement";
import type { CoachStore } from "@/lib/plan/coachGate";

/** The real, database-backed coach store. Shared by every route that spends a coach run. */
export const coachStore: CoachStore = {
  getPlan: getPlanId,
  getUsed: (u, plan) => getUsed(u, "coach", plan),
  consume: (u, plan) => consume(u, "coach", plan),
  reserve: (u, plan) => reserveUsage(u, "coach", plan),
  refund: (u, plan) => refund(u, "coach", plan),
  claimStep: claimCoachStep,
  releaseStep: releaseCoachStep,
};
