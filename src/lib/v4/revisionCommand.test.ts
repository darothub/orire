import { describe, expect, it } from "vitest";
import { sampleCV } from "@/lib/cv/sample";
import { revisionCommand, revisionScopeMatches } from "./revisionCommand";

describe("conversational restoration", () => {
  it.each([
    "Undo", "Please undo my last change", "Revert the changes you just made",
    "Could you roll back the last edit?", "Go back to the previous version",
    "You reduced the Mastercard experience bulletins tp two, revert the last change",
  ])("recognizes %s", text => expect(revisionCommand(text)).toEqual({ direction: "undo" }));

  it("recognizes redo and scope while excluding questions and negation", () => {
    expect(revisionCommand("Redo the last change")).toEqual({ direction: "redo" });
    expect(revisionCommand("Revert the changes you made to my Mastercard experience on the CV")).toEqual({ direction: "undo", scope: "my Mastercard experience on the CV" });
    expect(revisionCommand("How do I undo an edit?")).toBeNull();
    expect(revisionCommand("Do not undo anything")).toBeNull();
  });

  it("matches a single employer exactly and refuses unrelated visible or structural changes", () => {
    const before = { data: sampleCV, template: "aurora" };
    const after = { ...before, data: { ...sampleCV, experience: sampleCV.experience.map((e, i) => i ? e : { ...e, highlights: e.highlights.slice(0, 2) }) } };
    expect(revisionScopeMatches("my Monzo experience on the CV", before, after)).toBe(true);
    expect(revisionScopeMatches("Babylon Health experience", before, after)).toBe(false);
    expect(revisionScopeMatches("work experience", before, after)).toBe(true);
    expect(revisionScopeMatches("summary", before, after)).toBe(false);
    const mixed = { ...after, data: { ...after.data, basics: { ...after.data.basics, summary: "Other edit" } } };
    expect(revisionScopeMatches("Monzo experience", before, mixed)).toBe(false);
    const hidden = { ...after, data: { ...after.data, skills: after.data.skills.map(s => ({ ...s, id: s.id + "-changed" })) } };
    expect(revisionScopeMatches("experience", before, hidden)).toBe(false);
    expect(revisionScopeMatches("Monzo experience", before, { ...after, template: "noir" })).toBe(false);
  });
});
