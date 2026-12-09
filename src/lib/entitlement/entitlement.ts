/** Legacy compatibility entry; persistence is owned by the billing module. */
export { currentMonth, periodFor } from "@/modules/billing/contracts";
export type { EntitlementSummary, StripeSubscriptionState, MetricUsage, UsageSummary } from "@/modules/billing/contracts";

type Persistence = typeof import("@/composition/billingPersistence").billingPersistence;
function forward<K extends keyof Persistence>(name: K): Persistence[K] {
  return (async (...args: unknown[]) => {
    const { billingPersistence } = await import("@/composition/billingPersistence");
    const operation = billingPersistence[name] as (...values: unknown[]) => Promise<unknown>;
    return operation(...args);
  }) as Persistence[K];
}

export const getPlanId = forward("getPlanId");
export const getUsed = forward("getUsed");
export const consume = forward("consume");
export const refund = forward("refund");
export const refundPeriod = forward("refundPeriod");
export const reserveUsage = forward("reserveUsage");
export const claimCoachStep = forward("claimCoachStep");
export const purgeExpiredCoachSteps = forward("purgeExpiredCoachSteps");
export const releaseCoachStep = forward("releaseCoachStep");
export const getEntitlementSummary = forward("getEntitlementSummary");
export const getUsageSummary = forward("getUsageSummary");
export const setPlanId = forward("setPlanId");
export const getEntitlementRow = forward("getEntitlementRow");
export const findUserIdByStripeCustomer = forward("findUserIdByStripeCustomer");
export const linkStripeCustomer = forward("linkStripeCustomer");
export const applyStripeSubscription = forward("applyStripeSubscription");
export const clearStripeSubscription = forward("clearStripeSubscription");
export const claimDownload = forward("claimDownload");

export const reconcileSubscription = forward("reconcileSubscription");
export const recordRefineSuccess = forward("recordRefineSuccess");
