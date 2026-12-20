import { beforeEach, describe, expect, it, vi } from "vitest";
import { sampleCV } from "@/lib/cv/sample";
import { runCvExport } from "./exportRun";
const mocks = vi.hoisted(() => ({ authorize: vi.fn(), record: vi.fn(), build: vi.fn(), refresh: vi.fn(), funnel: vi.fn() }));
vi.mock("@/app/actions/activity", () => ({ authorizeExport: mocks.authorize, recordExport: mocks.record }));
vi.mock("@/lib/export/docx", () => ({ exportCVtoDocx: mocks.build }));
vi.mock("@/lib/export/pdf", () => ({ exportCVtoPDF: vi.fn() }));
vi.mock("@/lib/analytics/funnel", () => ({ funnel: { firstExport: mocks.funnel } }));
vi.mock("@/lib/store/usageStore", () => ({ useUsageStore: { getState: () => ({ refresh: mocks.refresh }) } }));
const base = { cv: sampleCV, template: "aurora", name: "My CV", format: "docx" as const, mode: "paged" as const, embedData: false, paperId: "copilot-cv-paper" as const, actor: "owner", current: () => true };
beforeEach(() => { vi.clearAllMocks(); mocks.authorize.mockResolvedValue({ ok: true, used: 1, cap: 3 }); mocks.build.mockResolvedValue(true); mocks.record.mockResolvedValue({ ok: true }); });
describe("shared CV export", () => {
  it("never builds, records or files a denied download", async () => {
    mocks.authorize.mockResolvedValue({ ok: false, block: { title: "Download limit reached", body: "Upgrade" } });
    const file = vi.fn();
    expect(await runCvExport({ ...base, file })).toMatchObject({ kind: "err", text: "Download limit reached, Upgrade" });
    expect(mocks.authorize).toHaveBeenCalledWith("owner");
    expect(mocks.build).not.toHaveBeenCalled(); expect(mocks.record).not.toHaveBeenCalled(); expect(file).not.toHaveBeenCalled();
  });
  it("authorizes once, records only the completed download, files only on request", async () => {
    const file = vi.fn().mockResolvedValue(true);
    expect(await runCvExport({ ...base, file })).toMatchObject({ kind: "ok" });
    expect(mocks.authorize).toHaveBeenCalledTimes(1); expect(mocks.build).toHaveBeenCalledWith("My CV", sampleCV);
    expect(mocks.record).toHaveBeenCalledWith({ format: "docx", template: "aurora", company: null }, "owner"); expect(file).toHaveBeenCalledTimes(1);
    expect(await runCvExport(base)).toMatchObject({ kind: "ok" }); expect(file).toHaveBeenCalledTimes(1);
  });
  it("rejects overlap and a changed source after authorization", async () => {
    let release!: (v: unknown) => void; let current = true;
    mocks.authorize.mockReturnValue(new Promise(resolve => { release = resolve; }));
    const first = runCvExport({ ...base, current: () => current });
    expect(await runCvExport(base)).toMatchObject({ kind: "err" });
    current = false; release({ ok: true, used: 1, cap: 3 });
    expect(await first).toMatchObject({ kind: "err" }); expect(mocks.build).not.toHaveBeenCalled(); expect(mocks.authorize).toHaveBeenCalledTimes(1);
  });
  it("does not report a downloaded file as failed if private filing fails", async () => {
    const file = vi.fn().mockRejectedValue(new Error("Offline"));
    expect(await runCvExport({ ...base, file })).toMatchObject({ kind: "ok", text: expect.stringContaining("library copy could not be saved") });
  });
});
