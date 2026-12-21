import { describe, expect, it } from "vitest";
import type { CVData } from "@/lib/cv/schema";
import { findCrossEntryAchievementCandidates } from "./crossEntryAchievements";

const makeCv = (a: string[], b: string[]): CVData => ({
  experience: [
    { id: "one", company: "First", highlights: a },
    { id: "two", company: "Second", highlights: b },
  ],
  projects: [],
} as unknown as CVData);

describe("cross-entry achievement suggestions", () => {
  it.each([
    ["engineering", "Improved payment processing reliability through Kafka retry controls and monitoring.", "Improved payment processing reliability through Kafka retry controls and monitoring."],
    ["finance", "Reconciled monthly ledger balances using audited variance reports and controls.", "Reconciled monthly ledger balances using audited variance reports and controls."],
    ["healthcare", "Coordinated patient discharge plans using clinical handoff checklists and documentation.", "Coordinated patient discharge plans using clinical handoff checklists and documentation."],
    ["marketing", "Optimized campaign attribution using audience segmentation and conversion reporting.", "Optimized campaign attribution using audience segmentation and conversion reporting."],
  ])("%s: flags candidate but never changes evidence", (_domain, first, second) => {
    const cv = makeCv([first], [second]);
    const original = JSON.stringify(cv);
    expect(findCrossEntryAchievementCandidates(cv)).toHaveLength(1);
    expect(JSON.stringify(cv)).toBe(original);
  });
  it("preserves different figures in clinical and financial achievements", () => {
    const cv = makeCv(
      ["Reduced clinical discharge delays by 20% using structured care coordination."],
      ["Reduced clinical discharge delays by 35% using structured care coordination."],
    );
    expect(findCrossEntryAchievementCandidates(cv)).toEqual([]);
  });

  it("suggests overlapping claims without modifying either entry", () => {
    const cv = makeCv(
      ["Reduced payment latency by optimizing Kafka consumer batching and caching."],
      ["Optimizing Kafka consumer batching and caching reduced payment latency."],
    );
    const original = JSON.stringify(cv);
    const candidates = findCrossEntryAchievementCandidates(cv);
    expect(candidates).toHaveLength(1);
    expect(candidates[0].first.entryId).toBe("one");
    expect(candidates[0].second.entryId).toBe("two");
    expect(JSON.stringify(cv)).toBe(original);
  });

  it("does not conflate distinct numerical outcomes", () => {
    const cv = makeCv(
      ["Reduced payment latency by 30% through Kafka consumer batching and caching."],
      ["Reduced payment latency by 15% through Kafka consumer batching and caching."],
    );
    expect(findCrossEntryAchievementCandidates(cv)).toEqual([]);
  });

  it("does not suggest short generic descriptions or duplicate bullets within one entry", () => {
    const cv = makeCv(["Built APIs", "Built APIs"], ["Designed services"]);
    expect(findCrossEntryAchievementCandidates(cv)).toEqual([]);
  });
});
