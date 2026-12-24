import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/store/libraryStore", () => ({ useLibraryStore: { getState: () => ({ refreshFromCloud: async () => {} }) } }));
vi.mock("@/lib/store/applyStorageScope", () => ({ getStorageScopeState: () => ({ ready: true, userId: "u", generation: 1 }) }));
import { sampleCV } from "@/lib/cv/sample";
import { useCVStore } from "@/lib/store/cvStore";
import { settleStudioResource } from "./cvResourceClient";

const saved = { id: "c1", updatedAt: "2026-12-24T09:00:01.000Z", title: "CV", company: null, template: "aurora", baseline: null, shared: false,
  data: { ...sampleCV, basics: { ...sampleCV.basics, summary: "Approved" } } };
describe("settling an approval that took a moment to save", () => {
  beforeEach(() => useCVStore.setState({ cv: sampleCV, activeTemplate: "aurora", baseline: null, started: true, cloudBinding: { id: "c1", updatedAt: "2026-12-24T09:00:00.000Z" } }));
  it("takes the approved content and keeps a template picked meanwhile", () => {
    const before = useCVStore.getState();
    useCVStore.setState({ activeTemplate: "noir" });
    expect(settleStudioResource(before, saved)).toBe(true);
    expect(useCVStore.getState()).toMatchObject({ cv: saved.data, activeTemplate: "noir", cloudBinding: { id: "c1", updatedAt: saved.updatedAt } });
  });
  it("leaves newer Studio edits alone", () => {
    const before = useCVStore.getState();
    const edited = { ...sampleCV, basics: { ...sampleCV.basics, summary: "Typed meanwhile" } };
    useCVStore.setState({ cv: edited });
    expect(settleStudioResource(before, saved)).toBe(false);
    expect(useCVStore.getState().cv).toBe(edited);
  });
});
