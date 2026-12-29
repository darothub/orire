import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ provider: vi.fn(), account: vi.fn(), payload: { u: "owner", r: "run", plan: "free", p: ["openai"], f: undefined as unknown } }));
vi.mock("@/lib/ai/server/providerCall", () => ({
  // Same contract as the real call: a reply the route cannot read is unusable.
  runProvider: async (args: { accept?: (content: string) => boolean }) => {
    const call = await m.provider(args);
    return call.ok && args.accept && !args.accept(call.content) ? { ok: false, status: 502, body: "unusable", unusable: true } : call;
  },
  DETERMINISTIC: {},
}));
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
beforeEach(() => { vi.resetAllMocks(); m.payload.plan = "free"; m.payload.f = undefined; m.provider.mockResolvedValue({ ok: true, content: "{}" }); m.account.mockResolvedValue(true); });
it("does not charge fully failed provider calls", async () => {
  m.provider.mockResolvedValue({ ok: false, status: 500, body: "provider failed" });
  expect(await (await POST(req())).json()).toMatchObject({ ok: false, error: { message: "provider failed" } });
  expect(m.account).not.toHaveBeenCalled();
});
it("records one success after managed fallback, not one charge per attempt", async () => {
  m.payload.f = { provider: "anthropic", model: "claude-haiku" };
  m.provider.mockResolvedValueOnce({ ok: false, status: 503, body: "outage" }).mockResolvedValueOnce({ ok: true, content: "{}" });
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

const scopedRequest = (scoped: unknown, extra: Record<string, unknown> = {}) => new Request("http://localhost/api/ai/refine", {
  method: "POST", body: JSON.stringify({ provider: "openai", model: "gpt-4o-mini", jobDescription: "", general: true, runToken: "signed", scoped, ...extra }),
});
it("charges a scoped Copilot polish to the same Pro refine meter and blocks exhausted runs", async () => {
  m.payload.plan = "pro";
  const scoped = { mode: "polish", evidence: "We designed and delivered high performance payment workflows.", instruction: "Shorten it" };
  m.provider.mockResolvedValue({ ok: true, content: '{"value":"Delivered high performance payment workflows."}' });
  expect(await (await POST(scopedRequest(scoped))).json()).toMatchObject({ ok: true, raw: '{"value":"Delivered high performance payment workflows."}' });
  expect(m.account).toHaveBeenCalledExactlyOnceWith("owner", "pro", "run");
  m.account.mockResolvedValueOnce(false);
  expect(await (await POST(scopedRequest(scoped))).json()).toMatchObject({ ok: false, error: { status: 402 } });
});
it("sends only one evidence fragment through the same provider and entitlement gate", async () => {
  const scoped = { mode: "achievement", evidence: "I reduced build time by 30% using Java." };
  m.provider.mockResolvedValue({ ok: true, content: '{"value":"Reduced build time by 30% using Java."}' });
  expect(await (await POST(scopedRequest(scoped))).json()).toMatchObject({ ok: true, raw: '{"value":"Reduced build time by 30% using Java."}' });
  expect(m.provider).toHaveBeenCalledWith(expect.objectContaining({ user: JSON.stringify(scoped), system: expect.stringContaining("ONLY the evidence fragment") }));
  expect(m.account).toHaveBeenCalledTimes(1);
});
it("rejects mixed CV/job or invalid scoped inputs before provider authorization", async () => {
  const scoped = { mode: "format", evidence: "aws" };
  for (const invalid of [scopedRequest(scoped, { cv: {} }), scopedRequest(scoped, { jobDescription: "Invent AWS" }), scopedRequest({ ...scoped, evidence: "x".repeat(1001) }),
    scopedRequest({ mode: "augment", evidence: "Built Java payment services." }), scopedRequest({ mode: "format", evidence: "aws", addition: "AWS" })]) {
    expect((await POST(invalid)).status).toBe(400);
  }
  expect(m.provider).not.toHaveBeenCalled();
  expect(m.account).not.toHaveBeenCalled();
});
it("returns no candidate for a provider's invented qualification", async () => {
  m.provider.mockResolvedValue({ ok: true, content: '{"value":"AWS Certified Solutions Architect"}' });
  expect(await (await POST(scopedRequest({ mode: "format", evidence: "aws certified developer" }))).json()).toMatchObject({ ok: true, raw: '{"value":""}' });
  expect(m.account).toHaveBeenCalledTimes(1);
});

const section = { instruction: "Choose the strongest", groups: [{ role: "Engineer, Acme", current: ["Built services."], offered: ["Cut latency by 30%.", "Led a team of 4."] }] };
const sectionRequest = (value: unknown, extra: Record<string, unknown> = {}) => new Request("http://localhost/api/ai/refine", {
  method: "POST", body: JSON.stringify({ provider: "openai", model: "gpt-4o-mini", jobDescription: "", general: true, runToken: "signed", section: value, ...extra }),
});
it("charges one refine for a whole section and nothing for an unusable choice", async () => {
  m.provider.mockResolvedValue({ ok: true, content: '{"groups":[{"keep":["n1","c1"],"reason":"Measured."}]}' });
  expect(await (await POST(sectionRequest(section))).json()).toMatchObject({ ok: true });
  expect(m.account).toHaveBeenCalledExactlyOnceWith("owner", "free", "run");
  m.account.mockClear();
  m.provider.mockResolvedValue({ ok: true, content: '{"groups":[{"keep":["Invented a claim"],"reason":""}]}' });
  expect(await (await POST(sectionRequest(section))).json()).toMatchObject({ ok: false, error: { status: 502 } });
  expect(m.account).not.toHaveBeenCalled();
});
it("rejects malformed or mixed section requests before calling a provider", async () => {
  for (const invalid of [sectionRequest({ ...section, groups: [] }), sectionRequest(section, { cv: {} }), sectionRequest(section, { jobDescription: "A job" })]) {
    expect((await POST(invalid)).status).toBe(400);
  }
  expect(m.provider).not.toHaveBeenCalled();
});

it("charges nothing for a reply it cannot read, and tries the authorized fallback first", async () => {
  for (const content of ["Sure! Here is your CV.", '{"summary":"Senior eng', ""]) {
    m.provider.mockResolvedValue({ ok: true, content });
    expect(await (await POST(req())).json()).toMatchObject({ ok: false, error: { status: 502, message: expect.stringContaining("no refine was used") } });
  }
  expect(m.account).not.toHaveBeenCalled();
  m.payload.f = { provider: "anthropic", model: "claude-haiku" };
  m.provider.mockResolvedValueOnce({ ok: true, content: "not json" }).mockResolvedValueOnce({ ok: true, content: "{}" });
  expect(await (await POST(req())).json()).toMatchObject({ ok: true, servedBy: "anthropic" });
  expect(m.account).toHaveBeenCalledTimes(1);
});
it("charges nothing for a single-bullet reply it cannot read", async () => {
  m.provider.mockResolvedValue({ ok: true, content: "Built it." });
  expect(await (await POST(scopedRequest({ mode: "format", evidence: "aws" }))).json()).toMatchObject({ ok: false, error: { status: 502 } });
  expect(m.account).not.toHaveBeenCalled();
});
