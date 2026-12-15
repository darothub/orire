import { expect, it, vi } from "vitest";
import { executeChat } from "./chat";
const input = { message: "Help with my CV", cv: "", description: "", history: [] };
it("delegates one bounded request and validates the reply", async () => {
  const generate = vi.fn(async () => '{"intent":"review","reply":"Review your CV first."}');
  expect(await executeChat(input, { generate })).toEqual({ ok: true, reply: { intent: "review", reply: "Review your CV first." } });
  expect(generate).toHaveBeenCalledTimes(1);
});
it("distinguishes provider failure and invalid output", async () => {
  expect(await executeChat(input, { generate: async () => null })).toEqual({ ok: false, reason: "unavailable" });
  expect(await executeChat(input, { generate: async () => "" })).toEqual({ ok: false, reason: "invalid-reply" });
});
