import { expect, it } from "vitest";
import { sampleCV } from "@/lib/cv/sample";
import { CHAT_STATE_MAX, parseChatInput } from "@/lib/occ/chat";
import { copilotState } from "./copilotState";
import type { Proposals } from "./copilotEdits";

const refine = (count: number): Proposals => ({ kind: "refine", before: sampleCV, after: sampleCV, skipped: new Set([2]),
  changes: Array.from({ length: count }, (_, i) => ({ id: `exp:${i}`, kind: "experience" as const, label: `Role ${i + 1}`, before: ["a"], after: ["b".repeat(400)] })) });

it("numbers the open suggestions and marks the skipped ones", () => {
  const state = JSON.parse(copilotState({ proposals: refine(2), screen: "Edit" })!);
  expect(state).toMatchObject({ screen: "Edit", suggestions: { from: "refine", items: [{ n: 1, target: "Role 1" }, { n: 2, skipped: true }] } });
});
it("always fits the request limit, and says nothing when nothing is open", () => {
  const state = copilotState({ proposals: refine(40) })!;
  expect(state.length).toBeLessThanOrEqual(CHAT_STATE_MAX);
  expect(parseChatInput({ message: "hi", interpreter: true, state })).toMatchObject({ state });
  expect(copilotState({ proposals: null })).toBeUndefined();
  expect(parseChatInput({ message: "hi", interpreter: true, state: "no" })).toBeNull();
});
it("does not offer suggestions the CV has moved on from", () => {
  const state = JSON.parse(copilotState({ proposals: refine(2), open: false, screen: "Edit", last: { intent: "refine", result: "Summary", instruction: "", cv: "", description: "" } })!);
  expect(state).toEqual({ screen: "Edit", lastResult: { action: "refine", result: "Summary" } });
});
