import { describe, expect, it } from "vitest";
import { accountTiles, changeLabel, changeTargets } from "./accountPlan";

describe("account plan tiles", () => {
  it("shows free lifetime meters and locks interview", () => {
    const tiles = accountTiles("free", null, 1);
    expect(tiles.map((tile) => [tile.label, tile.value, tile.hint, tile.percent])).toEqual([
      ["Refinements", "1 of 3", "Lifetime", 33],
      ["Copilot", "0 of 2", "Lifetime", 0],
      ["Downloads", "0 of 3", "Lifetime", 0],
      ["Interview", "Locked", "Included on Pro", null],
    ]);
  });

  it("uses the server meter when one is loaded", () => {
    const [refine] = accountTiles("pro", {
      refine: { used: 4, cap: 30, remaining: 26, scope: "monthly" },
    }, 0);
    expect(refine).toMatchObject({ value: "4 of 30", hint: "This month", percent: 13 });
  });

  it("does not draw a bar for an unlimited meter", () => {
    const tiles = accountTiles("career", null, 9);
    expect(tiles.find((tile) => tile.metric === "refine")).toMatchObject({
      value: "Unlimited",
      hint: "Included",
      percent: null,
      locked: false,
    });
  });

  it("offers the next plan as Upgrade and keeps cancel out of the change list", () => {
    expect(changeTargets("free", false)).toEqual(["pro", "career"]);
    expect(changeLabel("pro", "free")).toBe("Upgrade");
    expect(changeLabel("career", "free")).toBe("Switch");
    expect(changeTargets("pro", true)).toEqual(["career"]);
    expect(changeTargets("pro", false)).toEqual(["free", "career"]);
  });
});
