import { describe, expect, it } from "vitest";
import { sampleCV } from "@/lib/cv/sample";
import { revisionChanges, restoreSelectedChanges } from "./revisionSelection";
import type { CvContent } from "./cvResource";

const original = (): CvContent => ({ data: structuredClone(sampleCV), template: "aurora" });
function bullets(content: CvContent, values: string[]) {
  const next = structuredClone(content);
  next.data.experience[0].highlights = values;
  return next;
}

describe("selective saved revision restoration", () => {
  it("restores a removed bullet from a mixed older edit without overwriting newer fields", () => {
    const before = original(), after = bullets(before, before.data.experience[0].highlights.slice(0, 2));
    after.data.basics.summary = "Rewritten summary";
    const current = structuredClone(after);
    current.data.basics.summary = "Even newer summary";
    current.data.skills[0].items.push("Newer skill");
    current.data.experience[1].highlights.push("Newer experience");
    current.template = "noir";
    const choices = revisionChanges(before, after, current);
    const bullet = choices.find(c => c.label.includes("Monzo") && c.label.includes("Removed item"))!;
    expect(bullet).toMatchObject({ restored: before.data.experience[0].highlights[2], available: true });
    expect(choices.find(c => c.label === "Summary")?.available).toBe(false);
    const restored = restoreSelectedChanges(before, after, current, [bullet.id]);
    expect(restored).toEqual({ ...current, data: { ...current.data, experience: [before.data.experience[0], current.data.experience[1]] } });
    expect(restoreSelectedChanges(before, after, current, [bullet.id, choices.find(c => c.label === "Summary")!.id])).toBeNull();
    expect(current.data.experience[0].highlights).toHaveLength(2);
    expect(restoreSelectedChanges(before, after, restored!, [bullet.id])).toBeNull();
  });

  it("restores individual adjacent deleted bullets in original order, including across requests", () => {
    const before = bullets(original(), ["A", "B", "C", "D"]);
    const after = bullets(before, ["A", "D"]);
    const picks = revisionChanges(before, after, after);
    expect(picks.map(c => [c.restored, c.available])).toEqual([["B", true], ["C", true]]);
    const one = restoreSelectedChanges(before, after, after, [picks[1].id])!;
    expect(one.data.experience[0].highlights).toEqual(["A", "C", "D"]);
    expect(restoreSelectedChanges(before, after, one, [picks[0].id])).toEqual(before);
    expect(restoreSelectedChanges(before, after, after, picks.map(p => p.id))).toEqual(before);
    const conflict = bullets(after, ["A", "new", "D"]);
    expect(revisionChanges(before, after, conflict).every(p => !p.available)).toBe(true);
    expect(restoreSelectedChanges(before, after, conflict, [picks[0].id])).toBeNull();
  });

  it("restores a changed item by stable record ID while preserving unrelated new bullets and reordered roles", () => {
    const before = bullets(original(), ["A", "B"]);
    const after = bullets(before, ["Edited A", "B"]);
    const current = bullets(after, ["Edited A", "Later B", "C"]);
    current.data.experience.reverse();
    const [option] = revisionChanges(before, after, current);
    expect(option.available).toBe(true);
    expect(restoreSelectedChanges(before, after, current, [option.id])?.data.experience[1].highlights).toEqual(["A", "Later B", "C"]);
    expect(restoreSelectedChanges(before, after, bullets(after, ["Changed again", "B"]), [option.id])).toBeNull();
  });

  it("uses a full list guard for duplicated or reordered bullet text", () => {
    const before = bullets(original(), ["A", "A", "B"]);
    const after = bullets(before, ["A", "B"]);
    expect(revisionChanges(before, after, after)).toHaveLength(1);
    expect(restoreSelectedChanges(before, after, after, [0])).toEqual(before);
    expect(restoreSelectedChanges(before, after, bullets(after, ["A", "B", "C"]), [0])).toBeNull();
    const reorderBefore = bullets(original(), ["A", "B"]);
    const reorderAfter = bullets(reorderBefore, ["B", "A"]);
    expect(revisionChanges(reorderBefore, reorderAfter, reorderAfter)).toHaveLength(1);
    expect(restoreSelectedChanges(reorderBefore, reorderAfter, reorderAfter, [0])).toEqual(reorderBefore);
  });

  it("rejects foreign IDs, duplicates, empty picks and newer same-field edits; restores template separately", () => {
    const before = original(), after = structuredClone(before);
    after.template = "noir"; after.data.basics.title = "New headline";
    const current = structuredClone(after);
    current.data.basics.title = "Later headline";
    const options = revisionChanges(before, after, current);
    const template = options.find(p => p.label === "Template")!;
    expect(template.available).toBe(true);
    expect(restoreSelectedChanges(before, after, current, [template.id])).toEqual({ ...current, template: before.template });
    for (const invalid of [[], [-1], [2000], [template.id, template.id], [1.5]]) {
      expect(restoreSelectedChanges(before, after, current, invalid)).toBeNull();
    }
  });
});
