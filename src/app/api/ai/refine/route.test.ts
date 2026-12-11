import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ provider: vi.fn(), account: vi.fn(), payload: { u: "owner", r: "run", plan: "free", p: ["openai"], f: undefined as unknown } }));
vi.mock("@/lib/ai/server/providerCall", () => ({ runProvider: m.provider, DETERMINISTIC: {} }));
vi.mock("@/lib/ai/server/serverKey", () => ({ serverKeyFor: () => "test-key", notConfiguredMessage: () => "not configured" }));
vi.mock("@/lib/ai/server/fakeProvider", () => ({ fakeAiFor: () => false, fakeRefinePatch: () => "fake" }));
vi.mock("@/lib/plan/runToken", () => ({ verifyRunToken: () => ({ ok: true, payload: m.payload }) }));
vi.mock("@/lib/auth/guard", () => ({ requireVerifiedUser: async () => ({ ok: true, userId: "owner" }) }));
vi.mock("@/lib/ratelimit/guard", () => ({ aiRateLimit: async () => null }));
vi.mock("@/lib/ai/server/limits", () => ({ bodyTooLarge: () => null, validateInputSize: () => null }));
vi.mock("@/lib/ai/prompt", () => ({ PATCH_SYSTEM: "test", buildPatchPrompt: () => "test" }));
vi.mock("@/lib/entitlement/entitlement", () => ({ recordRefineSuccess: m.account }));
import { POST } from "./route";
const req = () => new Request("http://localhost/api/ai/refine", { method: "POST", body: JSON.stringify({ provider: "openai", model: "gpt-4o-mini", cv: {}, jobDescription: "test", runToken: "signed" }) });
beforeEach(() => { vi.resetAllMocks(); m.payload.f = undefined; m.provider.mockResolvedValue({ ok: true, content: "result" }); m.account.mockResolvedValue(true); });
it("does not charge fully failed provider calls", async () => {
  m.provider.mockResolvedValue({ ok: false, status: 500, body: "provider failed" });
  expect(await (await POST(req())).json()).toMatchObject({ ok: false, error: { message: "provider failed" } });
  expect(m.account).not.toHaveBeenCalled();
});
it("records one success after managed fallback, not one charge per attempt", async () => {
  m.payload.f = { provider: "anthropic", model: "claude-haiku" };
  m.provider.mockResolvedValueOnce({ ok: false, status: 503, body: "outage" }).mockResolvedValueOnce({ ok: true, content: "fallback" });
  expect(await (await POST(req())).json()).toMatchObject({ ok: true, servedBy: "anthropic" });
  expect(m.provider).toHaveBeenCalledTimes(2);
  expect(m.account).toHaveBeenCalledTimes(1);
  expect(m.account).toHaveBeenCalledWith("owner", "free", "run");
});
it("fails closed on quota exhaustion and accounting storage failure", async () => {
  m.account.mockResolvedValueOnce(false);
  expect(await (await POST(req())).json()).toMatchObject({ ok: false, error: { status: 402 } });
  m.account.mockRejectedValueOnce(new Error("private database details"));
  const body = await (await POST(req())).json();
  expect(body).toMatchObject({ ok: false, error: { status: 503 } });
  expect(JSON.stringify(body)).not.toContain("private database details");
});
