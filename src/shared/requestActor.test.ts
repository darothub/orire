import { afterEach, expect, it, vi } from "vitest";
import { expectedActorMatches, fetchForActor } from "./requestActor";
afterEach(() => vi.unstubAllGlobals());

it("accepts legacy clients and matching actors but rejects a stale or empty binding", () => {
  expect(expectedActorMatches(new Request("http://localhost"), "A")).toBe(true);
  for (const [value, expected] of [["A", true], ["B", false], ["", false]] as const) {
    expect(expectedActorMatches(new Request("http://localhost", { headers: { "X-Orire-Actor": value } }), "A")).toBe(expected);
  }
});
it("binds the captured actor without mutating existing headers or body", async () => {
  const request = vi.fn<(input: string, init: RequestInit) => Promise<Response>>().mockResolvedValue(new Response());
  vi.stubGlobal("fetch", request);
  const headers = { "Content-Type": "application/json", "X-Orire-Actor": "old" };
  await fetchForActor("A", "/api/occ/chat", { method: "POST", headers, body: "{}" });
  const [, init] = request.mock.calls[0];
  expect(new Headers(init.headers).get("x-orire-actor")).toBe("A");
  expect(new Headers(init.headers).get("content-type")).toBe("application/json");
  expect(init.body).toBe("{}");
  expect(headers["X-Orire-Actor"]).toBe("old");
});
