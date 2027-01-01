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
it("tells the interpreter what the user decided, briefly", async () => {
  const { historyTurn } = await import("./copilotState");
  const { chatRecord } = await import("@/lib/occ/chatRecord");
  const change = (label: string) => ({ label, before: "Old", after: "New wording ".repeat(200) });
  const turn = historyTurn({ role: "OCC", text: "You declined these changes.", record: chatRecord({ kind: "declined", title: "You declined 1 change", changes: [change("Summary")], skipped: ["Skills"] }) });
  expect(turn.text).toMatch(/^You declined these changes\. \[declined: Summary: "New wording .*…"\. Skipped: Skills\]$/);
  expect(turn).not.toHaveProperty("record");
  const long = historyTurn({ role: "OCC", text: "x".repeat(4000), record: chatRecord({ kind: "approved", title: "Many", changes: Array.from({ length: 30 }, (_, i) => change(`Role ${i}`)) }) });
  expect(long.text.length).toBeLessThanOrEqual(1000);
  expect(long.text).toContain("[approved: Role 0");
  expect(historyTurn({ role: "you", text: "Hi" })).toEqual({ role: "you", text: "Hi" });
});

it("tells the interpreter what the last keyword check found, unless there is no room for it", () => {
  const keywords = { coverage: 23, found: ["rabbitmq"], missing: ["kafka"] };
  expect(JSON.parse(copilotState({ proposals: null, keywords })!)).toEqual({ keywords });
  const long = { coverage: 1, found: Array(40).fill("x".repeat(90)), missing: [] };
  expect(JSON.parse(copilotState({ proposals: null, screen: "Edit", keywords: long })!)).toEqual({ screen: "Edit" });
});
