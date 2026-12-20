import { afterEach, describe, expect, it, vi } from "vitest";
import { requestRetone } from "./retoneRun";
import { analyzeTone } from "./retone";
import { sampleCV } from "@/lib/cv/sample";

// The real scope manager imports all account-bound stores and NextAuth.
// Control only the observable account boundary; use the real run coordinator,
// settings and grounding logic in these unit tests.
const scope = vi.hoisted(() => ({ ready: true, userId: "account-a", generation: 1 }));
vi.mock("@/lib/store/applyStorageScope", () => ({
  getStorageScopeState: () => ({ ...scope }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  Object.assign(scope, { ready: true, userId: "account-a", generation: 1 });
});

describe("shared Studio and Copilot voice rewrite", () => {
  const tone = analyzeTone(sampleCV);
  it("rejects a second context rather than sharing its response or sending a second request", async () => {
    let finish!: (value: unknown) => void;
    const response = new Promise(done => { finish = done; });
    const fetch = vi.fn((url: string, init: RequestInit) => {
      expect(url).toBe("/api/ai/retone");
      expect(init.method).toBe("POST");
      return response;
    });
    vi.stubGlobal("fetch", fetch);
    const first = requestRetone(sampleCV, tone, "Studio");
    const other = { ...sampleCV, basics: { ...sampleCV.basics, fullName: "Other CV" } };
    expect(await requestRetone(other, { ...tone, label: "Technical" }, "Copilot")).toMatchObject({ ok: false, title: "Rewrite in progress" });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetch.mock.calls[0][1].body as string).cv.basics.fullName).toBe(sampleCV.basics.fullName);
    finish({ json: async () => ({ ok: true, raw: JSON.stringify({ summary: "Clear product design experience." }) }) });
    expect(await first).toMatchObject({ ok: true, preview: { cv: { basics: { fullName: sampleCV.basics.fullName, summary: "Clear product design experience." } } } });
  });

  it("rejects a response after the account scope changes", async () => {
    let finish!: (value: unknown) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise(done => { finish = done; })));
    const pending = requestRetone(sampleCV, tone, "Copilot");
    Object.assign(scope, { userId: "account-b", generation: 2 });
    finish({ json: async () => ({ ok: true, raw: JSON.stringify({ summary: "Old account response." }) }) });
    expect(await pending).toMatchObject({ ok: false, title: "Workspace changed" });
  });

  it("changes wording only, preserving identity, titles, skills, history and row IDs", async () => {
    const patch = {
      title: "Unapproved title", summary: "Focused product design experience.",
      experience: [{ ref: 0, role: "Invented role", highlights: ["Designed product experiences."] }],
      skills: [{ category: "Invented", items: ["Kubernetes"] }],
    };
    vi.stubGlobal("fetch", vi.fn(async () => ({ json: async () => ({ ok: true, raw: JSON.stringify(patch) }) })));
    const result = await requestRetone(sampleCV, tone, "Copilot");
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.body);
    const cv = result.preview.cv;
    expect(cv).toEqual({ ...sampleCV, basics: { ...sampleCV.basics, summary: patch.summary },
      experience: sampleCV.experience.map((entry, index) => index === 0 ? { ...entry, highlights: patch.experience[0].highlights } : entry) });
  });

  it("rejects unsupported figures and surfaces provider failures without retrying", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce({ json: async () => ({ ok: true, raw: JSON.stringify({ summary: "Delivered 987654321 results." }) }) })
      .mockResolvedValueOnce({ status: 429, json: async () => ({ ok: false, error: { status: 429, message: "Rate limit" } }) });
    vi.stubGlobal("fetch", fetch);
    expect(await requestRetone(sampleCV, tone, "Studio")).toMatchObject({ ok: false, title: "Rewrite needs evidence" });
    expect(await requestRetone(sampleCV, tone, "Copilot")).toMatchObject({ ok: false, body: "Rate limit", status: 429 });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
