import type { Metric, MetricUsage, PlanId } from "@/modules/billing/contracts";
import { meterFor, nextPlan, PLAN_ORDER, PLANS } from "@/lib/plan/plan";

/** The four figures on the approved account page. Other meters stay enforced, not tiled. */
export const ACCOUNT_METRICS = ["refine", "chat", "download", "interview"] as const;
export type AccountMetric = (typeof ACCOUNT_METRICS)[number];

const LABELS: Record<AccountMetric, string> = {
  refine: "Refinements",
  chat: "Copilot",
  download: "Downloads",
  interview: "Interview",
};

export interface AccountTile {
  metric: AccountMetric;
  label: string;
  value: string;
  hint: string;
  /** Fill percent when the meter is finite and included. Null when locked or unlimited. */
  percent: number | null;
  locked: boolean;
}

export function accountTiles(
  plan: PlanId,
  metrics: Partial<Record<Metric, MetricUsage>> | null,
  refineFallback: number,
): AccountTile[] {
  return ACCOUNT_METRICS.map((metric) => accountTile(plan, metric, metrics?.[metric] ?? null, metric === "refine" ? refineFallback : 0));
}

export function accountTile(
  plan: PlanId,
  metric: AccountMetric,
  usage: MetricUsage | null,
  fallbackUsed: number,
): AccountTile {
  const rule = meterFor(plan, metric);
  const cap = usage?.cap ?? rule.cap;
  const used = usage?.used ?? fallbackUsed;
  const scope = usage?.scope ?? rule.scope;
  const locked = cap === 0;
  const next = nextPlan(plan);
  const percent = cap !== null && cap > 0 ? Math.min(100, Math.round((used / cap) * 100)) : null;
  return {
    metric,
    label: LABELS[metric],
    value: locked ? "Locked" : cap === null ? "Unlimited" : `${used} of ${cap}`,
    hint: locked
      ? next ? `Included on ${next.label}` : "Not included"
      : cap === null
        ? "Included"
        : scope === "monthly" ? "This month" : "Lifetime",
    percent,
    locked,
  };
}

/** Paid plans other than the current one. Free is only offered when there is no subscription to cancel. */
export function changeTargets(current: PlanId, hasSubscription: boolean): PlanId[] {
  return PLAN_ORDER.filter((id) => id !== current && !(id === "free" && hasSubscription));
}

export function changeLabel(id: PlanId, current: PlanId): "Upgrade" | "Switch" | "Select" {
  if (id === "free") return "Select";
  return nextPlan(current)?.id === id ? "Upgrade" : "Switch";
}

export function changeDetail(id: PlanId): string {
  if (id === "pro") return "30 refines and Copilot replies each month";
  if (id === "career") return "Unlimited refines and premium models";
  return PLANS[id].blurb;
}

export function upgradeCaption(id: PlanId): string {
  if (id === "pro") return "Adds interview practice and cover letters";
  if (id === "career") return "Adds premium models and unlimited refines";
  return PLANS[id].blurb;
}
