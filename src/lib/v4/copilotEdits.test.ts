import { describe, expect, it } from "vitest";
import { blankCV } from "@/lib/cv/schema";
import { diffCv } from "@/lib/ai/cvDiff";
import { editRequest, selectedDraft, versionChanges, type Proposals } from "./copilotEdits";

const cv = blankCV();
cv.basics.summary = "Developed Java payment services for clients.";
cv.experience[0].highlights = ["Built SQL reports for customers."];
const summary = "Developed payment services using Java for clients.";
const bullet = "Built reports for customers using SQL.";
const item = (cvEvidence: string, sampleWording: string) => ({
  requirement: "Clarity", suggestion: "Rephrase", assessment: "supported" as const, cvEvidence, sampleWording, question: null,
});
const review: Proposals = { before: cv, kind: "review", advice: {
  summary: "", disclaimer: "", nextSteps: [], recommendations: [
    item(cv.basics.summary, summary), item("Java payment services", "Payment services using Java"),
    item(cv.experience[0].highlights[0], bullet), item(cv.basics.summary, "Invented a brand new role"),
    item(cv.basics.summary, summary),
  ],
} };

describe("conversational CV edits", () => {
  it.each(["Apply the first and third recommendations", "Please accept #1, #3.", "Apply recommendations 1 & 3", "Apply 1st and 3rd to my CV"])("reads %s", text => {
    expect(editRequest(text)).toEqual([1, 3]);
  });
  it("distinguishes commands, ambiguous requests and normal chat", () => {
    expect(editRequest("Apply 1 and maybe 3")).toBe("invalid");
    expect(editRequest("Apply 0")).toBe("invalid");
    expect(editRequest("Should I apply 1?")).toBeNull();
    expect(editRequest("Apply for a role")).toBeNull();
    expect(editRequest("Undo my last edit")).toBe("undo");
    expect(editRequest("Compare versions")).toBe("compare");
    expect(editRequest("Save as a new version")).toBe("save");
  });
  it("prepares selected fields without editing the source", () => {
    const next = selectedDraft(review, [1, 3]);
    expect(next?.basics.summary).toBe(summary);
    expect(next?.experience[0].highlights).toEqual([bullet]);
    expect(cv.basics.summary).toBe("Developed Java payment services for clients.");
  });
  it("rejects the whole selection for partial, unsupported, duplicate or missing fields", () => {
    for (const n of [2, 4, 5, 6]) expect(selectedDraft(review, [1, n])).toBeNull();
    expect(selectedDraft(review, "all")).toBeNull();
  });
  it("respects skipped recommendations", () => {
    const source = { ...review, skipped: new Set([2, 3, 4, 5]) };
    expect(selectedDraft(source, "all")).toEqual(selectedDraft(review, [1]));
    expect(selectedDraft(source, [1, 3])).toBeNull();
  });
  it("limits refinement to selected and visible changes", () => {
    const after = structuredClone(cv);
    Object.assign(after.basics, { title: "Engineer", summary, email: "other@example.com" });
    const source: Proposals = { kind: "refine", before: cv, after, changes: diffCv(cv, after) };
    expect(selectedDraft(source, [2])?.basics).toEqual({ ...cv.basics, summary });
    expect(selectedDraft(source, [3])).toBeNull();
  });
  it("compares contact details and entire removed sections", () => {
    const other = structuredClone(cv);
    other.experience = [];
    other.basics.email = "other@example.com";
    expect(versionChanges(cv, other).map(c => c.label)).toEqual(["Contact", "Experience"]);
    expect(versionChanges(cv, cv)).toEqual([]);
  });
});
