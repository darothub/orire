import { beforeEach, expect, it, vi } from "vitest";
import { sampleCV } from "@/lib/cv/sample";
const m = vi.hoisted(() => ({
  saveBoundWorking: vi.fn(), loadWorking: vi.fn(),
  mergeFactLedger: vi.fn(), loadFacts: vi.fn(), createLibraryVersion: vi.fn(), listLibrary: vi.fn(),
}));
vi.mock("@/composition/documents", () => ({ documents: m }));
vi.mock("@/composition/publishing", () => ({ publishing: {} }));
vi.mock("@/composition/identity", () => ({ identity: { sessionIdentity: async () => ({ status: "verified", userId: "current" }) } }));
vi.mock("@/lib/auth/auth", () => ({ auth: async () => ({ user: { id: "current" } }) }));
vi.mock("@/lib/auth/guard", () => ({ requireVerifiedAction: async () => ({ ok: true, userId: "current" }) }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
import { loadWorkingCV, saveWorkingCV } from "./cv";
import { loadFactLedger, saveFactLedger } from "./facts";
import { createVersion, listVersions } from "./library";

const working = { data: sampleCV, template: "aurora", baseline: null, expected: null };
const version = { data: sampleCV, template: "aurora", baseline: null, title: "Private CV" };
beforeEach(() => vi.resetAllMocks());

it("rejects account-bound background first saves, facts and new versions before a resource is touched", async () => {
  expect(await saveWorkingCV(working, "previous")).toEqual({ ok: false, reason: "account-changed" });
  expect(await saveFactLedger([], "previous")).toEqual({ ok: false, reason: "account-changed" });
  expect(await createVersion(version, "previous")).toEqual({ ok: false, reason: "account-changed" });
  expect(await loadWorkingCV("previous")).toBeNull();
  expect(await loadFactLedger("previous")).toBeNull();
  expect(await listVersions("previous")).toEqual({ versions: [], activeId: null });
  for (const mock of Object.values(m)) expect(mock).not.toHaveBeenCalled();
});
it("uses the current authenticated actor for bound and legacy calls", async () => {
  m.saveBoundWorking.mockResolvedValue({ ok: true, id: "doc", updatedAt: "time" });
  m.createLibraryVersion.mockResolvedValue("doc");
  expect(await saveWorkingCV(working, "current")).toMatchObject({ ok: true });
  expect(await saveFactLedger([])).toEqual({ ok: true });
  expect(await createVersion(version, "current")).toMatchObject({ ok: true, id: "doc" });
  expect(m.saveBoundWorking).toHaveBeenCalledWith("current", working);
  expect(m.mergeFactLedger).toHaveBeenCalledWith("current", []);
  expect(m.createLibraryVersion).toHaveBeenCalledWith("current", version);
});
