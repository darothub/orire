/** Browser-safe billing contracts and shared meter policy. No infrastructure types. */
export type PlanId = "free" | "pro" | "career";
export type Metric = "refine" | "simulate" | "download" | "coach" | "chat" | "interview";
export interface MetricUsage {
  used: number;
  cap: number | null;
  remaining: number | null;
  scope: "lifetime" | "monthly";
}
export interface UsageSummary {
  plan: PlanId;
  metrics: Record<Metric, MetricUsage>;
}

export interface MeterRule {
  cap: number | null;
  scope: "lifetime" | "monthly";
}

export const PLAN_METERS: Record<PlanId, Record<Metric, MeterRule>> = {
  free: {
    refine: { cap: 3, scope: "lifetime" },
    simulate: { cap: 1, scope: "lifetime" },
    download: { cap: 3, scope: "lifetime" },
    coach: { cap: 0, scope: "lifetime" },
    chat: { cap: 5, scope: "lifetime" },
    interview: { cap: 0, scope: "lifetime" },
  },
  pro: {
    refine: { cap: 30, scope: "monthly" },
    simulate: { cap: null, scope: "lifetime" },
    download: { cap: null, scope: "lifetime" },
    coach: { cap: 10, scope: "monthly" },
    chat: { cap: 30, scope: "monthly" },
    interview: { cap: 15, scope: "monthly" },
  },
  career: {
    refine: { cap: null, scope: "lifetime" },
    simulate: { cap: null, scope: "lifetime" },
    download: { cap: null, scope: "lifetime" },
    coach: { cap: 40, scope: "monthly" },
    chat: { cap: null, scope: "lifetime" },
    interview: { cap: null, scope: "lifetime" },
  },
};

/** The usage rule for a plan + metric. */
export function meterFor(planId: PlanId, metric: Metric): MeterRule {
  return PLAN_METERS[planId][metric];
}

/** Convenience: the refine cap for a plan (null = unlimited). */
export function refineCap(planId: PlanId): number | null {
  return PLAN_METERS[planId].refine.cap;
}

export function currentMonth(now: Date = new Date()): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}
export function periodFor(plan: PlanId, metric: Metric, now: Date = new Date()): string {
  return meterFor(plan, metric).scope === "monthly" ? currentMonth(now) : "lifetime";
}
export interface UsageReservation { id: string; userId: string; metric: Metric; period: string; replayed: boolean; }

export interface EntitlementSummary {
  plan: PlanId;
  usedThisMonth: number;
  cap: number | null;
}

export interface StripeSubscriptionState {
  plan: PlanId;
  status: string;
  stripeSubscriptionId: string;
  currentPeriodEnd: Date | null;
}

/** Current provider state, resolved outside the entitlement transaction. */
export interface SubscriptionSnapshot {
  plan: PlanId;
  status: string;
  stripeSubscriptionId: string | null;
  currentPeriodEnd: Date | null;
}
