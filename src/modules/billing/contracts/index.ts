/** Browser-safe usage read contract. No provider, database or framework types. */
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
