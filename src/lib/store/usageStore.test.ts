import { afterEach, describe, expect, it, vi } from "vitest";
import type { UsageSummary } from "@/modules/billing/contracts";

const read = vi.hoisted(() => vi.fn<(actor?: string) => Promise<UsageSummary | null>>());
vi.mock("@/app/actions/usage", () => ({ readUsage: read }));
import { useUsageStore } from "./usageStore";

const metric = { used: 0, cap: 3, remaining: 3, scope: "lifetime" } as const;
const summary = (plan: UsageSummary["plan"]): UsageSummary => ({
  plan, metrics: { refine: metric, simulate: metric, download: metric, coach: metric, chat: metric, interview: metric },
});
const store = () => useUsageStore.getState();
function deferred() {
  let resolve!: (value: UsageSummary | null) => void;
  const promise = new Promise<UsageSummary | null>(done => { resolve = done; });
  return { promise, resolve };
}
afterEach(() => { store().bindAccount(null); store().setSummary(null); read.mockReset(); });

describe("account-bound usage mirror", () => {
  it("clears the old account immediately and rejects its delayed response", async () => {
    store().bindAccount("A");
    store().setSummary(summary("career"));
    const old = deferred();
    read.mockReturnValueOnce(old.promise);
    const pending = store().refresh();
    store().bindAccount("B");
    expect(store().summary).toBeNull();
    read.mockResolvedValueOnce(summary("free"));
    await store().refresh();
    old.resolve(summary("career"));
    await pending;
    expect(store().summary?.plan).toBe("free");
    expect(read.mock.calls).toEqual([["A"], ["B"]]);
  });
  it("does not restore a signed-out or previous same-account session", async () => {
    store().bindAccount("A");
    const old = deferred();
    read.mockReturnValueOnce(old.promise);
    const pending = store().refresh();
    store().bindAccount(null);
    await store().refresh();
    store().bindAccount("A");
    old.resolve(summary("career"));
    await pending;
    expect(store().summary).toBeNull();
    expect(read).toHaveBeenCalledTimes(1);
  });
  it("keeps the newest request rather than the last response", async () => {
    store().bindAccount("A");
    const first = deferred();
    read.mockReturnValueOnce(first.promise).mockResolvedValueOnce(summary("pro"));
    const slow = store().refresh();
    await store().refresh();
    first.resolve(summary("free"));
    await slow;
    expect(store().summary?.plan).toBe("pro");
  });
  it("does not start a refresh for a stale caller and retains same-account truth after transport failure", async () => {
    store().bindAccount("B");
    store().setSummary(summary("free"));
    await store().refresh("A");
    expect(read).not.toHaveBeenCalled();
    read.mockRejectedValueOnce(new Error("offline"));
    await store().refresh("B");
    expect(store().summary?.plan).toBe("free");
  });
});
