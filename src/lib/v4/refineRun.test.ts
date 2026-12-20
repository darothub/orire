import { afterEach, describe, expect, it, vi } from "vitest";

const authorize = vi.fn();
vi.mock("@/lib/store/applyStorageScope", () => ({ getStorageScopeState: () => ({ generation: 1 }) }));
vi.mock("@/app/actions/refine", () => ({ authorizeRefineRun: (...a: unknown[]) => authorize(...a) }));

import { runRefine } from "./refineRun";
import type { CVData } from "@/lib/cv/schema";

const cv = { basics: { fullName: "A" }, experience: [], projects: [], skills: [], education: [], certifications: [] } as unknown as CVData;

afterEach(() => { vi.restoreAllMocks(); authorize.mockReset(); });

describe("runRefine", () => {
  it("stops with the plan message when the run is not authorized", async () => {
    authorize.mockResolvedValue({ ok: false, block: { title: "Limit reached", body: "Upgrade for more." } });
    expect(await runRefine(cv, "role")).toEqual({ kind: "stopped", message: "Limit reached: Upgrade for more." });
  });
  it("stops with the API's message when the provider call fails", async () => {
    authorize.mockResolvedValue({ ok: true, token: "t" });
    vi.stubGlobal("fetch", vi.fn(async () => ({ json: async () => ({ ok: false, error: { message: "Provider down" } }) })));
    expect(await runRefine(cv, "role")).toEqual({ kind: "stopped", message: "Provider down" });
  });
  it("blocks concurrent Studio and Copilot authorizations without sharing unrelated results", async () => {
    let resolve!: (value: unknown) => void;
    authorize.mockImplementation(() => new Promise(done => { resolve = done; }));
    const first = runRefine(cv, "first job", undefined, "Studio");
    expect(await runRefine(cv, "different job", undefined, "Copilot")).toMatchObject({ kind: "stopped", message: expect.stringContaining("already in progress") });
    expect(authorize).toHaveBeenCalledTimes(1);
    resolve({ ok: false });
    expect((await first).kind).toBe("stopped");
  });
  it("never throws: a network failure becomes a stopped outcome", async () => {
    authorize.mockResolvedValue({ ok: true, token: "t" });
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    expect((await runRefine(cv, "role")).kind).toBe("stopped");
  });
});
