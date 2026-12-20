import { afterEach, describe, expect, it, vi } from "vitest";
import { runCvReview } from "./reviewRun";

afterEach(() => vi.unstubAllGlobals());
const advice = { summary: "Review", recommendations: [], nextSteps: [] };

describe("shared CV review service", () => {
  it("uses the same private general or job-specific API contract from either surface", async () => {
    const fetch = vi.fn(async (...args: [string, RequestInit]) => { expect(args[0]).toBe("/api/occ/advise"); return { ok: true, json: async () => ({ advice }) }; });
    vi.stubGlobal("fetch", fetch);
    const jd = "Backend engineer responsible for distributed application services";
    expect(await runCvReview("CV evidence", "", { instruction: "Focus on clarity" }, "Studio")).toEqual(advice);
    expect(await runCvReview("CV evidence", jd, undefined, "Copilot")).toEqual(advice);
    expect(JSON.parse(fetch.mock.calls[0][1].body as string)).toMatchObject({ general: true, description: "", saveRun: false, useSavedProfile: false, guidance: { instruction: "Focus on clarity" } });
    expect(JSON.parse(fetch.mock.calls[1][1].body as string)).toMatchObject({ general: false, description: jd, saveRun: false, useSavedProfile: false });
  });
  it("rejects access errors without showing advice", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => ({ error: "Review requires Career" }) })));
    await expect(runCvReview("CV", "", undefined, "Studio")).rejects.toThrow("Review requires Career");
  });
});
