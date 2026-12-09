import type Stripe from "stripe";
import type { SubscriptionSnapshot } from "@/modules/billing/contracts";
import { planForPriceId } from "./stripe";

type ListSubscriptions = (params: Stripe.SubscriptionListParams) => Promise<Stripe.ApiList<Stripe.Subscription>>;

/** Read current customer state; event payloads are notifications, not authority. */
export async function loadSubscriptionSnapshot(customerId: string, list: ListSubscriptions): Promise<SubscriptionSnapshot> {
  const subscriptions: Stripe.Subscription[] = [];
  let after: string | undefined;
  for (let page = 0; ; page++) {
    const response = await list({ customer: customerId, status: "all", limit: 100, ...(after ? { starting_after: after } : {}) });
    for (const sub of response.data) {
      const owner = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
      if (owner !== customerId) throw new Error("Subscription customer mismatch.");
      subscriptions.push(sub);
    }
    if (!response.has_more) break;
    if (page >= 9 || !response.data.length) throw new Error("Subscription listing incomplete; retry reconciliation.");
    after = response.data[response.data.length - 1].id;
  }
  const active = subscriptions.filter(sub => sub.status === "active" || sub.status === "trialing");
  if (active.length > 1) throw new Error("Multiple active subscriptions require billing review.");
  const sub = active[0];
  if (!sub) {
    const latest = subscriptions.sort((a, b) => b.created - a.created)[0];
    return { plan: "free", status: latest?.status ?? "canceled", stripeSubscriptionId: null, currentPeriodEnd: null };
  }
  if (sub.items.data.length !== 1) throw new Error("Ambiguous subscription items require billing review.");
  const plan = planForPriceId(sub.items.data[0].price.id);
  if (!plan) throw new Error("Active subscription price is not mapped; retry after billing configuration is corrected.");
  const end = (sub as unknown as { current_period_end?: number }).current_period_end ??
    (sub.items.data[0] as unknown as { current_period_end?: number }).current_period_end;
  return { plan, status: sub.status, stripeSubscriptionId: sub.id, currentPeriodEnd: end ? new Date(end * 1000) : null };
}
