import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { runProvider } from "@/lib/ai/server/providerCall";
import { POST } from "./route";

const { reserve, refund } = vi.hoisted(() => ({ reserve: vi.fn(), refund: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/v4/access", () => ({ v4AiEnabled: () => true, requireV4User: async () => ({ userId: "u" }) }));
vi.mock("@/lib/ratelimit/guard", () => ({ aiRateLimit: async () => null }));
vi.mock("@/lib/plan/meterStore", () => ({
  meterStore: (metric: string) => ({ getPlan: async () => "free", reserve: metric === "chat" ? reserve : undefined }),
}));
vi.mock("@/lib/ai/server/providerCall", () => ({ runProvider: vi.fn(), DETERMINISTIC: { temperature: 0 } }));

const provider = vi.mocked(runProvider);
const send = (body: object = {}, actor = "u") => POST(new Request("https://example.test/api/occ/chat", {
  method: "POST", headers: { "x-orire-actor": actor }, body: JSON.stringify({ interpreter: true, message: "Review my CV", ...body }),
}));
const outage = { ok: false, status: 503, body: "provider diagnostic" } as const;
const review = { kind: "tool", transition: "start", tool: "review" };

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXT_PUBLIC_ORIRE_INTENT_INTERPRETER", "true");
  vi.stubEnv("ORIRE_FAKE_AI", "0");
  vi.stubEnv("OPENAI_API_KEY", "test");
  vi.stubEnv("ANTHROPIC_API_KEY", "test");
  reserve.mockResolvedValue(refund);
});
afterEach(() => vi.unstubAllEnvs());

it("blocks stale actors, malformed contexts and disabled interpretation before charging", async () => {
  expect((await send({}, "another-user")).status).toBe(403);
  for (const bad of [{ task: 5 }, { task: "{" }, { task: JSON.stringify({ turns: ["x".repeat(6000)] }) },
    { interview: "false" }, { interpreter: "true" }]) expect((await send(bad)).status).toBe(400);
  vi.stubEnv("NEXT_PUBLIC_ORIRE_INTENT_INTERPRETER", "false");
  expect((await send()).status).toBe(403);
  expect(reserve).not.toHaveBeenCalled();
  expect(provider).not.toHaveBeenCalled();
  provider.mockResolvedValueOnce({ ok: true, content: "Legacy chat" });
  expect(await (await send({ interpreter: false })).json()).toEqual({ intent: null, reply: "Legacy chat" });
});

it("does not invoke a provider at the reply limit", async () => {
  reserve.mockResolvedValueOnce(null);
  const res = await send();
  expect(res.status).toBe(402);
  expect(await res.json()).toMatchObject({ code: "no-runs" });
  expect(provider).not.toHaveBeenCalled();
});

it("bills one reply across successful failover, returning the union directly", async () => {
  provider.mockResolvedValueOnce(outage).mockResolvedValueOnce({ ok: true, content: JSON.stringify(review) });
  const res = await send();
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual(review);
  expect(provider).toHaveBeenCalledTimes(2);
  expect(provider.mock.calls[0][0].opts?.maxTokens).toBeGreaterThan(500);
  expect(reserve).toHaveBeenCalledTimes(1);
  expect(refund).not.toHaveBeenCalled();
});

it("signals limited mode only after both providers are unavailable and refunds once", async () => {
  provider.mockResolvedValue(outage);
  const res = await send();
  expect(res.status).toBe(503);
  expect(await res.json()).toMatchObject({ code: "interpreter-unavailable" });
  expect(provider).toHaveBeenCalledTimes(2);
  expect(refund).toHaveBeenCalledTimes(1);
});

it("uses a single configured provider rather than a stand-in, and does not treat missing configuration as failover", async () => {
  vi.stubEnv("OPENAI_API_KEY", "");
  provider.mockResolvedValueOnce({ ok: true, content: JSON.stringify(review) });
  expect(await (await send()).json()).toEqual(review);
  expect(provider.mock.calls[0][0].provider).toBe("anthropic");
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  vi.stubEnv("NODE_ENV", "production");
  const res = await send();
  expect(await res.json()).not.toHaveProperty("code");
  expect(refund).toHaveBeenCalledTimes(1);
});

it("refunds malformed replies, upstream input errors and unexpected exceptions without authorizing fallback", async () => {
  provider.mockResolvedValueOnce({ ok: true, content: "plain text" }).mockResolvedValueOnce({ ok: true, content: "still plain text" })
    .mockResolvedValueOnce({ ...outage, status: 400 }).mockRejectedValueOnce(new Error("unexpected"));
  for (const status of [502, 502, 503]) {
    const res = await send();
    expect(res.status).toBe(status);
    expect(await res.json()).not.toHaveProperty("code");
  }
  expect(refund).toHaveBeenCalledTimes(3);
});

it("exercises the same parser and meter for keyless edit, clarification, answer and tool fixtures", async () => {
  vi.stubEnv("ORIRE_FAKE_AI", "1");
  const cv = "experience: Northwind (Engineer), 3 items\n3: Led reviews.";
  const swap = await send({ cv, message: 'The bulletin 3 below under Northwind should include "Ran" instead of "Led"' });
  expect(await swap.json()).toMatchObject({ kind: "edit", operations: [{ action: "replace", position: 3, from: "Led", value: "Ran" }] });
  const augment = await send({ cv, message: 'Change the Northwind bullet to include "32% faster"\n\nLed reviews.' });
  expect(await augment.json()).toMatchObject({ kind: "edit", operations: [{ action: "augment", from: "Led reviews.", value: "32% faster" }] });
  expect(await (await send({ message: "Improve that bullet" })).json()).toMatchObject({ kind: "clarify" });
  expect(await (await send({ message: "Cancel" })).json()).toMatchObject({ kind: "answer", transition: "cancel" });
  expect(await (await send()).json()).toEqual(review);
  expect(provider).not.toHaveBeenCalled();
  expect(reserve).toHaveBeenCalledTimes(5);
  expect(refund).not.toHaveBeenCalled();
});
