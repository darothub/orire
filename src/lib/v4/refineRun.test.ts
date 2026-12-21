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

describe("scoped bullet refinement", () => {
  const full = {
    basics: { fullName: "Jane Example", title: "Engineer", summary: "Experienced developer.", email: "", phone: "", location: "", links: [] },
    experience: [{ id: "e1", company: "Example", role: "Engineer", highlights: ["Built reports using SQL.", "Developed payment services using Java."] }],
    projects: [], education: [], skills: [], certifications: [], order: ["summary", "experience"],
  } satisfies CVData;

  it("clarifies ambiguous singular requests before authorization", async () => {
    expect(await runRefine(full, "", { instruction: "Improve this bullet" })).toMatchObject({ kind: "stopped" });
    expect(authorize).not.toHaveBeenCalled();
  });

  it("uses only the selected replacement and preserves siblings despite broader model output", async () => {
    authorize.mockResolvedValue({ ok: true, token: "t" });
    const fetch = vi.fn(async (_url: string, options: RequestInit) => {
      expect(JSON.parse(String(options.body)).cv.experience[0].highlights).toEqual(["Developed payment services using Java."]);
      return { json: async () => ({ ok: true, raw: JSON.stringify({ summary: "Not approved", experience: [{ ref: 0, highlights: ["Developed Java payment services."] }] }) }) };
    });
    vi.stubGlobal("fetch", fetch);
    const result = await runRefine(full, "", { instruction: "Improve Example bullet 2" });
    expect(result.kind).toBe("changes");
    if (result.kind !== "changes") return;
    expect(result.after).toEqual({ ...full, experience: [{ ...full.experience[0], highlights: ["Built reports using SQL.", "Developed Java payment services."] }] });
    expect(result.edit).toMatchObject({ action: "replace", index: 1, entryId: "e1" });
    expect(result.changes).toHaveLength(1);
    expect(result.changes[0]).toMatchObject({ label: "Experience · Example · bullet 2", before: ["Developed payment services using Java."], after: ["Developed Java payment services."] });
  });
});

describe("evidence-only refinement", () => {
  const original = {
    basics: { fullName: "Jane Example", title: "Engineer", summary: "Private summary.", email: "", phone: "", location: "", links: [] },
    experience: [{ id: "e1", company: "Example", role: "Engineer", highlights: ["Built reports using SQL."] }],
    projects: [], education: [{ id: "edu", institution: "University", degree: "msc" }], skills: [], certifications: [], order: ["summary", "experience", "education"],
  } satisfies CVData;

  it("clarifies missing achievement evidence without authorizing a paid run", async () => {
    const result = await runRefine(original, "JD", { instruction: "Draft bullet for Example" });
    expect(result).toMatchObject({ kind: "stopped", message: expect.stringContaining("confirmed facts") });
    expect(authorize).not.toHaveBeenCalled();
  });
  it("sends no CV, JD or stale prior context; reconstructs only the append", async () => {
    authorize.mockResolvedValue({ ok: true, token: "t" });
    const fetch = vi.fn(async (_url: string, options: RequestInit) => {
      const body = JSON.parse(String(options.body));
      expect(body.scoped).toEqual({ mode: "achievement", evidence: "I built payment services using Java." });
      expect(body.jobDescription).toBe("");
      expect(body.cv).toBeUndefined();
      expect(body.guidance).toBeUndefined();
      return { json: async () => ({ ok: true, raw: '{"value":"Built Java payment services."}' }) };
    });
    vi.stubGlobal("fetch", fetch);
    const result = await runRefine(original, "Must have AWS", { instruction: "Draft bullet for Example: I built payment services using Java.", previousInstruction: "Use AWS" });
    expect(result.kind).toBe("changes");
    if (result.kind !== "changes") return;
    expect(result.after).toEqual({ ...original, experience: [{ ...original.experience[0], highlights: ["Built reports using SQL.", "Built Java payment services."] }] });
    expect(result.changes[0]).toMatchObject({ label: "Experience · Example · add bullet", evidence: "I built payment services using Java.", before: ["Not present"], after: ["Built Java payment services."] });
    expect(result.edit).toMatchObject({ action: "append", entryId: "e1" });
  });
  it("rejects extra output fields and allows only the intended field format", async () => {
    authorize.mockResolvedValue({ ok: true, token: "t" });
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce({ json: async () => ({ ok: true, raw: '{"value":"MSc","summary":"Invented"}' }) })
      .mockResolvedValueOnce({ json: async () => ({ ok: true, raw: '{"value":"MSc"}' }) }));
    const guidance = { instruction: "Format education University degree" };
    expect((await runRefine(original, "", guidance)).kind).toBe("none");
    const result = await runRefine(original, "", guidance);
    expect(result.kind).toBe("changes");
    if (result.kind !== "changes") return;
    expect(result.after).toEqual({ ...original, education: [{ ...original.education[0], degree: "MSc" }] });
    expect(result.edit).toMatchObject({ kind: "set-field", section: "education", field: "degree", entryId: "edu" });
  });
});
