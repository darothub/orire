import { afterEach, describe, expect, it, vi } from "vitest";
import { requestIdealCandidate } from "./simulationRun";
import { sampleCV } from "@/lib/cv/sample";

afterEach(() => vi.unstubAllGlobals());

describe("shared Studio/Copilot ideal candidate", () => {
  it("rejects an overlapping different job instead of attaching the wrong response or charging twice", async () => {
    let resolve!: (value: unknown) => void;
    const response = new Promise(done => { resolve = done; });
    const fetch = vi.fn((...args: [string, RequestInit]) => { expect(args[0]).toBe("/api/ai/simulate"); return response; });
    vi.stubGlobal("fetch", fetch);
    const first = requestIdealCandidate("Backend engineer", "Studio");
    const second = await requestIdealCandidate("Frontend engineer", "Copilot");
    expect(second).toMatchObject({ ok: false, title: "Simulation in progress" });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetch.mock.calls[0][1].body as string)).toMatchObject({ jobDescription: "Backend engineer" });
    resolve({ json: async () => ({ ok: true, raw: JSON.stringify({ ...sampleCV, basics: { ...sampleCV.basics, fullName: "Ideal Candidate" } }) }) });
    expect(await first).toMatchObject({ ok: true, ideal: { basics: { fullName: "Ideal Candidate" } } });
    await requestIdealCandidate("Frontend engineer", "Copilot");
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("preserves metering errors without producing a benchmark", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ json: async () => ({ ok: false, error: { status: 402, message: "No simulations left" } }) })));
    expect(await requestIdealCandidate("Another role", "Copilot")).toMatchObject({ ok: false, body: "No simulations left", status: 402 });
  });
});
