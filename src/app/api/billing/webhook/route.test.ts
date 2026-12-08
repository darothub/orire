import { afterEach, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({
  construct: vi.fn(), retrieve: vi.fn(), process: vi.fn(), apply: vi.fn(), clear: vi.fn(), tx: {},
}));
vi.mock("@/lib/billing/stripe", () => ({
  isStripeConfigured: () => true,
  getStripe: () => ({ webhooks: { constructEvent: m.construct }, subscriptions: { retrieve: m.retrieve } }),
  planForPriceId: () => "pro",
}));
vi.mock("@/lib/billing/webhookDedupe", () => ({ processWebhookEvent: m.process }));
vi.mock("@/lib/entitlement/entitlement", () => ({ applyStripeSubscription: m.apply, clearStripeSubscription: m.clear }));
vi.mock("@/lib/obs/logger", () => ({ logger: { error: vi.fn() } }));
import { POST } from "./route";
const req = () => new Request("http://localhost/api/billing/webhook", { method: "POST", headers: { "stripe-signature": "signed" }, body: "exact raw payload" });
beforeEach(() => {
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "test-secret");
  vi.clearAllMocks();
  m.process.mockImplementation(async (_id, _type, apply) => { await apply(m.tx); return { claimed: true }; });
  m.apply.mockResolvedValue(true);
});
afterEach(() => { vi.unstubAllEnvs(); });
it("verifies the raw payload before claiming or changing entitlements", async () => {
  m.construct.mockImplementationOnce(() => { throw new Error("bad signature"); });
  expect((await POST(req())).status).toBe(400);
  expect(m.construct).toHaveBeenCalledWith("exact raw payload", "signed", "test-secret");
  expect(m.process).not.toHaveBeenCalled();
  expect(m.apply).not.toHaveBeenCalled();
});
it("passes the ledger transaction into active entitlement updates", async () => {
  m.construct.mockReturnValue({ id: "evt_test", type: "customer.subscription.updated", data: { object: {
    id: "sub_test", customer: "cus_test", status: "active", items: { data: [{ price: { id: "price_test" } }] },
  } } });
  expect((await POST(req())).status).toBe(200);
  expect(m.apply).toHaveBeenCalledWith("cus_test", expect.objectContaining({ plan: "pro" }), m.tx);
});
it("does not grant a paid plan for an inactive checkout subscription", async () => {
  m.construct.mockReturnValue({ id: "evt_test", type: "checkout.session.completed", data: { object: { customer: "cus_test", subscription: "sub_test" } } });
  m.retrieve.mockResolvedValue({ id: "sub_test", status: "incomplete", items: { data: [{ price: { id: "price_test" } }] } });
  expect((await POST(req())).status).toBe(200);
  expect(m.apply).not.toHaveBeenCalled();
});
