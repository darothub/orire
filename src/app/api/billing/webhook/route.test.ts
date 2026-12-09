import { afterEach, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ construct: vi.fn(), list: vi.fn(), process: vi.fn(), reconcile: vi.fn(), snapshot: null as unknown }));
vi.mock("@/lib/billing/stripe", () => ({
  isStripeConfigured: () => true,
  getStripe: () => ({ webhooks: { constructEvent: m.construct }, subscriptions: { list: m.list } }),
  planForPriceId: () => "pro",
}));
vi.mock("@/lib/billing/webhookDedupe", () => ({ processWebhookEvent: m.process }));
vi.mock("@/lib/entitlement/entitlement", () => ({ reconcileSubscription: m.reconcile }));
vi.mock("@/lib/obs/logger", () => ({ logger: { error: vi.fn() } }));
import { POST } from "./route";
const req = () => new Request("http://localhost/api/billing/webhook", { method: "POST", headers: { "stripe-signature": "signed" }, body: "exact raw payload" });
const active = { id: "sub_current", customer: "cus_test", status: "active", created: 2, items: { data: [{ price: { id: "price_test" } }] } };
beforeEach(() => {
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "test-secret");
  vi.resetAllMocks();
  m.list.mockResolvedValue({ data: [active], has_more: false });
  m.reconcile.mockImplementation(async (_id, _type, customer, load) => { m.snapshot = await load(customer); return { claimed: true }; });
});
afterEach(() => { vi.unstubAllEnvs(); });
it("verifies raw signature before loading or mutating billing state", async () => {
  m.construct.mockImplementationOnce(() => { throw new Error("bad signature"); });
  expect((await POST(req())).status).toBe(400);
  expect(m.construct).toHaveBeenCalledWith("exact raw payload", "signed", "test-secret");
  expect(m.reconcile).not.toHaveBeenCalled();
  expect(m.list).not.toHaveBeenCalled();
});
it("reconciles current state instead of an out-of-order event payload", async () => {
  m.construct.mockReturnValue({ id: "evt_old", type: "customer.subscription.updated", data: { object: active } });
  m.list.mockResolvedValue({ data: [{ ...active, status: "canceled" }], has_more: false });
  expect((await POST(req())).status).toBe(200);
  expect(m.snapshot).toMatchObject({ plan: "free", status: "canceled", stripeSubscriptionId: null });
});
it("does not let an old deletion clear a replacement active subscription", async () => {
  m.construct.mockReturnValue({ id: "evt_deleted", type: "customer.subscription.deleted", data: { object: { id: "sub_old", customer: "cus_test" } } });
  expect((await POST(req())).status).toBe(200);
  expect(m.snapshot).toMatchObject({ plan: "pro", stripeSubscriptionId: "sub_current" });
});
it("returns retryable failure when customer linkage has not completed", async () => {
  m.construct.mockReturnValue({ id: "evt_test", type: "checkout.session.completed", data: { object: { customer: "cus_test", subscription: "sub_test" } } });
  m.reconcile.mockRejectedValue(new Error("customer not linked yet"));
  expect((await POST(req())).status).toBe(500);
  expect(m.process).not.toHaveBeenCalled();
});
