import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createVersion: vi.fn(), saveWorkingCV: vi.fn(), fetchCvResource: vi.fn(), activate: vi.fn(), refresh: vi.fn(),
  scope: { ready: true, userId: "u1" as string | null, generation: 1 },
}));
vi.mock("@/app/actions/library", () => ({ createVersion: mocks.createVersion }));
vi.mock("@/app/actions/cv", () => ({ saveWorkingCV: mocks.saveWorkingCV }));
vi.mock("@/lib/store/applyStorageScope", () => ({ getStorageScopeState: () => mocks.scope }));
vi.mock("@/lib/store/libraryStore", () => ({ useLibraryStore: { getState: () => ({ activate: mocks.activate, refreshFromCloud: mocks.refresh }) } }));
vi.mock("./cvResourceClient", async (original) => ({ ...(await original<typeof import("./cvResourceClient")>()), fetchCvResource: mocks.fetchCvResource }));

import { sampleCV } from "@/lib/cv/sample";
import { useCVStore } from "@/lib/store/cvStore";
import { workingCVIsSaved } from "@/lib/store/persistWorkingCV";
import { useSyncStore } from "@/lib/store/syncStore";
import { newBuilderCv } from "./cvBuilder";
import { saveWorkingNow, startNewCv } from "./workingCv";

const binding = { id: "old", updatedAt: "2026-12-01T00:00:00.000Z" };
const later = "2026-12-02T00:00:00.000Z";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.scope = { ready: true, userId: "u1", generation: 1 };
  useSyncStore.setState({ status: "idle", saved: null });
  useCVStore.setState({ cv: sampleCV, started: true, activeTemplate: "aurora", baseline: null, cloudBinding: binding });
  mocks.fetchCvResource.mockResolvedValue({ ...binding, title: "Old", company: null, template: "aurora", data: sampleCV, baseline: null, shared: false });
  mocks.createVersion.mockResolvedValue({ ok: true, id: "new" });
  mocks.activate.mockImplementation(async (id: string) => {
    useCVStore.getState().hydrateFromCloud({ cv: newBuilderCv(), template: "aurora", baseline: null, binding: { id, updatedAt: later } });
  });
});

describe("startNewCv", () => {
  it("creates a separate inactive version, then opens it", async () => {
    expect(await startNewCv("Design roles")).toBe("started");
    expect(mocks.createVersion).toHaveBeenCalledWith(expect.objectContaining({ title: "Design roles", makeActive: false }), "u1");
    expect(mocks.saveWorkingCV).not.toHaveBeenCalled();
    expect(useCVStore.getState().cloudBinding?.id).toBe("new");
    expect(workingCVIsSaved()).toBe(true);
  });

  it("saves unsaved edits to the current CV before leaving it", async () => {
    useCVStore.getState().setBasics({ fullName: "Edited just now" });
    mocks.saveWorkingCV.mockImplementation(async () => {
      expect(mocks.createVersion).not.toHaveBeenCalled();
      return { ok: true, id: "old", updatedAt: later };
    });
    expect(await startNewCv("Next")).toBe("started");
    expect(mocks.saveWorkingCV).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ basics: expect.objectContaining({ fullName: "Edited just now" }) }), expected: binding }), "u1");
  });

  it("creates nothing and keeps the editor when the current CV can’t be saved", async () => {
    useCVStore.getState().setBasics({ fullName: "Edited just now" });
    mocks.saveWorkingCV.mockResolvedValue({ ok: false, reason: "conflict" });
    expect(await startNewCv("Next")).toBe("current-unsaved");
    expect(mocks.createVersion).not.toHaveBeenCalled();
    expect(useCVStore.getState().cv.basics.fullName).toBe("Edited just now");
  });

  it("reports a rejected create without touching the current CV", async () => {
    mocks.createVersion.mockResolvedValue({ ok: false, reason: "unverified" });
    expect(await startNewCv("Next")).toBe("not-created");
    expect(useCVStore.getState().cv).toBe(sampleCV);
  });
});

describe("saveWorkingNow", () => {
  it("waits for a running autosave, then saves against the revision it produced", async () => {
    mocks.saveWorkingCV.mockResolvedValue({ ok: true, id: "old", updatedAt: "2026-12-03T00:00:00.000Z" });
    useSyncStore.setState({ status: "saving" });
    const pending = saveWorkingNow();
    expect(mocks.saveWorkingCV).not.toHaveBeenCalled();
    useCVStore.setState({ cloudBinding: { id: "old", updatedAt: later } });
    useSyncStore.setState({ status: "saved" });
    expect(await pending).toBe(true);
    expect(mocks.saveWorkingCV.mock.calls[0][0].expected.updatedAt).toBe(later);
  });

  it("is honest about failure", async () => {
    mocks.saveWorkingCV.mockRejectedValue(new Error("offline"));
    expect(await saveWorkingNow()).toBe(false);
    expect(useSyncStore.getState().status).toBe("error");
  });

  it("does not save for an account that is no longer signed in", async () => {
    mocks.scope = { ...mocks.scope, userId: null };
    expect(await saveWorkingNow()).toBe(false);
    expect(mocks.saveWorkingCV).not.toHaveBeenCalled();
  });
});
