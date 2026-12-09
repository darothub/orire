import type Stripe from "stripe";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadSubscriptionSnapshot } from "./subscriptionSnapshot";
const sub = (overrides: Record<string, unknown> = {}) => ({ id: "sub_test", customer: "cus_test", status: "active", created: 1, items: { data: [{ price: { id: "price_pro" } }] }, ...overrides }) as Stripe.Subscription;
const page = (data: Stripe.Subscription[], has_more = false) => ({ data, has_more }) as Stripe.ApiList<Stripe.Subscription>;
beforeEach(() => { vi.stubEnv("STRIPE_PRICE_PRO", "price_pro"); });
afterEach(() => { vi.unstubAllEnvs(); });
it("loads all pages before choosing current access", async () => {
  const list = vi.fn().mockResolvedValueOnce(page([sub({ id: "old", status: "canceled" })], true)).mockResolvedValueOnce(page([sub()]));
  expect(await loadSubscriptionSnapshot("cus_test", list)).toMatchObject({ plan: "pro", stripeSubscriptionId: "sub_test" });
  expect(list).toHaveBeenLastCalledWith({ customer: "cus_test", status: "all", limit: 100, starting_after: "old" });
});
it("rejects ambiguous, unmapped and foreign active subscriptions", async () => {
  for (const rows of [[sub(), sub({ id: "other" })], [sub({ items: { data: [{ price: { id: "unknown" } }] } })], [sub({ customer: "foreign" })]]) {
    await expect(loadSubscriptionSnapshot("cus_test", vi.fn().mockResolvedValue(page(rows)))).rejects.toThrow();
  }
});
it("does not grant from a partial or failed listing", async () => {
  await expect(loadSubscriptionSnapshot("cus_test", vi.fn().mockResolvedValue(page([], true)))).rejects.toThrow("incomplete");
  await expect(loadSubscriptionSnapshot("cus_test", vi.fn().mockRejectedValue(new Error("provider unavailable")))).rejects.toThrow("provider unavailable");
});
