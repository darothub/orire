import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ plan: vi.fn(), reserve: vi.fn(), provider: vi.fn(), undo: vi.fn() }));
vi.mock("@/lib/entitlement/entitlement", () => ({ getPlanId: m.plan, reserveUsage: m.reserve }));
vi.mock("@/lib/ai/server/providerRouter", () => ({ routeTask: () => ({ provider: "openai", model: "test-model" }) }));
vi.mock("@/lib/ai/server/providerCall", () => ({ DETERMINISTIC: {} }));
vi.mock("@/lib/ai/server/failover", () => ({ runRoutedWithFailover: m.provider }));
vi.mock("@/lib/ai/server/serverKey", () => ({ serverKeyFor: () => "test-key", notConfiguredMessage: () => "not configured" }));
vi.mock("@/lib/ai/server/fakeProvider", () => ({ fakeAiFor: () => false, fakeSimulatedCV: () => "fake" }));
vi.mock("@/lib/auth/guard", () => ({ requireVerifiedUser: async () => ({ ok: true, userId: "owner" }) }));
vi.mock("@/lib/ratelimit/guard", () => ({ aiRateLimit: async () => null }));
import { POST } from "./route";
const req = (body: unknown = { jobDescription: "Engineer responsible for robust services" }, actor = "owner") => new Request("http://localhost/api/ai/simulate", {
  method: "POST", headers: { "x-orire-actor": actor }, body: JSON.stringify(body),
});
beforeEach(() => {
  vi.resetAllMocks();
  m.plan.mockResolvedValue("free");
  m.reserve.mockResolvedValue(m.undo);
  m.provider.mockResolvedValue({ provider: "openai", model: "test", call: { ok: true, content: "result" } });
});
it("uses the atomic reservation as the admission gate before the provider runs", async () => {
  m.reserve.mockResolvedValueOnce(m.undo).mockResolvedValueOnce(null);
  const [a, b] = await Promise.all([POST(req()), POST(req())]);
  const results = await Promise.all([a.json(), b.json()]);
  expect(results.filter(result => result.ok)).toHaveLength(1);
  expect(results.find(result => !result.ok)).toMatchObject({ error: { status: 402 } });
  expect(m.reserve).toHaveBeenCalledTimes(2);
  expect(m.reserve).toHaveBeenCalledWith("owner", "simulate", "free");
  expect(m.provider).toHaveBeenCalledTimes(1);
  expect(m.undo).not.toHaveBeenCalled();
});
it("refunds only its reservation if the provider reports failure or throws", async () => {
  m.provider.mockResolvedValueOnce({ provider: "openai", model: "test", call: { ok: false, status: 503, body: "unavailable" } });
  expect(await (await POST(req())).json()).toMatchObject({ ok: false, error: { status: 503 } });
  expect(m.undo).toHaveBeenCalledTimes(1);
  m.provider.mockRejectedValueOnce(new Error("offline"));
  expect(await (await POST(req())).json()).toMatchObject({ ok: false });
  expect(m.undo).toHaveBeenCalledTimes(2);
});
it("does not meter unlimited paid simulation or proceed when accounting fails", async () => {
  m.plan.mockResolvedValueOnce("pro");
  expect(await (await POST(req())).json()).toMatchObject({ ok: true });
  expect(m.reserve).not.toHaveBeenCalled();
  m.reserve.mockRejectedValueOnce(new Error("private storage details"));
  const body = await (await POST(req())).json();
  expect(body).toMatchObject({ ok: false, error: { status: 503 } });
  expect(JSON.stringify(body)).not.toContain("private storage details");
  expect(m.provider).toHaveBeenCalledTimes(1);
});
it("rejects malformed or stale-account inputs without accessing the usage ledger or provider", async () => {
  for (const body of [null, [], { jobDescription: 123 }, { jobDescription: "  " }]) {
    expect((await POST(req(body))).status).toBe(400);
  }
  expect((await POST(req(undefined, "previous-account"))).status).toBe(403);
  expect(m.plan).not.toHaveBeenCalled();
  expect(m.reserve).not.toHaveBeenCalled();
  expect(m.provider).not.toHaveBeenCalled();
});
