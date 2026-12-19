import { describe, expect, it } from "vitest";
import { validateOccConversationSave } from "@/lib/occ/conversationSave";
import { COPILOT_AGENTS } from "./copilot";
import { parseResume, restoreResume } from "./copilotResume";

const resume = { composerMode: "refine", historyStart: 1, draftMissing: false, temporaryJob: false };
const input = {
  title: "Test", primaryAgent: "review", usedAgents: ["review"], turns: [{ role: "you", text: "Hello" }],
  context: {}, resume,
};

describe("Copilot recovery", () => {
  it.each(COPILOT_AGENTS)("restores $label without a queued action or attachment text", ({ id }) => {
    const saved = validateOccConversationSave({ ...input, resume: {
      ...resume, composerMode: id, pending: "Spend a credit", cv: "private", job: "private",
    } });
    expect(saved?.resume).toEqual({ ...resume, composerMode: id });
    expect(restoreResume(saved?.resume, 2, false)).toEqual({ ...resume, composerMode: id });
  });
  it("rejects malformed or out-of-range checkpoints", () => {
    for (const bad of [{ composerMode: "fake" }, { historyStart: -1 }, { historyStart: 2 },
      { historyStart: 0.5 }, { temporaryJob: "yes" }, { draftMissing: null }]) {
      expect(validateOccConversationSave({ ...input, resume: { ...resume, ...bad } })).toBeNull();
    }
    expect(parseResume(null, 2)).toBeNull();
  });
  it("rejects a stale CV link or job text marked temporary", () => {
    expect(validateOccConversationSave({ ...input, context: { cvDocumentId: "c123" }, resume: { ...resume, draftMissing: true } })).toBeNull();
    expect(validateOccConversationSave({ ...input, context: { jobDescription: "private" }, resume: { ...resume, temporaryJob: true } })).toBeNull();
  });
  it("never replays messages across missing documents or unknown legacy boundaries", () => {
    expect(restoreResume(null, 4, false)).toMatchObject({ composerMode: "auto", historyStart: 4 });
    expect(restoreResume(resume, 4, true).historyStart).toBe(4);
    expect(restoreResume({ ...resume, temporaryJob: true }, 4, false).historyStart).toBe(4);
    expect(restoreResume({ ...resume, draftMissing: true }, 4, false).historyStart).toBe(4);
  });
});
