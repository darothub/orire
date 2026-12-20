import { describe, expect, it, vi } from "vitest";
import { readCurrentUsage } from "./readUsage";
import type { UsageSummary } from "../contracts";

const metric = { used: 0, cap: 3, remaining: 3, scope: "lifetime" } as const;
const summary: UsageSummary = {
  plan: "free",
  metrics: { refine: metric, simulate: metric, download: metric, coach: metric, chat: metric, interview: metric },
};

describe("billing usage query", () => {
  it("does not access usage for signed-out callers", async () => {
    const usageFor = vi.fn();
    expect(await readCurrentUsage({ currentUserId: async () => null, usageFor })).toBeNull();
    expect(usageFor).not.toHaveBeenCalled();
  });
  it("uses only the authenticated actor and preserves the snapshot", async () => {
    const usageFor = vi.fn(async () => summary);
    expect(await readCurrentUsage({ currentUserId: async () => "actor", usageFor })).toEqual(summary);
    expect(usageFor).toHaveBeenCalledTimes(1);
    expect(usageFor).toHaveBeenCalledWith("actor");
  });
  it("rejects a request bound to a previous authenticated account before reading usage", async () => {
    const usageFor = vi.fn(async () => summary);
    expect(await readCurrentUsage({ currentUserId: async () => "new-actor", usageFor }, "old-actor")).toBeNull();
    expect(usageFor).not.toHaveBeenCalled();
  });
  it("keeps the display mirror null when usage storage fails", async () => {
    expect(await readCurrentUsage({
      currentUserId: async () => "actor",
      usageFor: async () => { throw new Error("unavailable"); },
    })).toBeNull();
  });
  it("does not silently turn identity failures into anonymous access", async () => {
    const usageFor = vi.fn();
    await expect(readCurrentUsage({
      currentUserId: async () => { throw new Error("identity unavailable"); },
      usageFor,
    })).rejects.toThrow("identity unavailable");
    expect(usageFor).not.toHaveBeenCalled();
  });
});
