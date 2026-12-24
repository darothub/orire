import { describe, expect, it } from "vitest";
import { sampleCV } from "@/lib/cv/sample";
import { changedText } from "./changedText";

describe("what changed on the CV", () => {
  it("finds reworded and added text only", () => {
    const first = sampleCV.experience[0];
    const after = { ...sampleCV, basics: { ...sampleCV.basics, summary: "New summary." },
      experience: [{ ...first, highlights: [...first.highlights, "Added bullet."] }, ...sampleCV.experience.slice(1)] };
    expect(changedText(sampleCV, after)).toEqual(["New summary.", "Added bullet."]);
  });
  it("points at the entry when text was only removed", () => {
    const first = sampleCV.experience[0];
    const after = { ...sampleCV, experience: [{ ...first, highlights: first.highlights.slice(1) }, ...sampleCV.experience.slice(1)] };
    expect(changedText(sampleCV, after)).toEqual([first.company]);
  });
  it("has nothing to show for a template change", () => expect(changedText(sampleCV, sampleCV)).toEqual([]));
});
