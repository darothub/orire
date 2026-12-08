import { afterEach, beforeEach, expect, it, vi } from "vitest";
const counter = vi.hoisted(() => ({ createMany: vi.fn(), updateMany: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: { usageCounter: counter } }));
import { reserveUsage, refund } from "./entitlement";
beforeEach(() => {
  counter.createMany.mockReset().mockResolvedValue({});
  counter.updateMany.mockReset().mockResolvedValue({ count: 1 });
});
afterEach(() => { vi.useRealTimers(); });
it("refunds the original month exactly once after rollover", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-31T23:59:59Z"));
  const undo = await reserveUsage("owner", "coach", "pro");
  expect(undo).not.toBeNull();
  vi.setSystemTime(new Date("2027-01-01T00:00:01Z"));
  await Promise.all([undo!(), undo!()]);
  expect(counter.updateMany).toHaveBeenCalledTimes(2);
  expect(counter.updateMany).toHaveBeenLastCalledWith({
    where: { userId: "owner", metric: "coach", period: "2026-12", count: { gt: 0 } },
    data: { count: { decrement: 1 } },
  });
});
it("does not touch storage for excluded capabilities", async () => {
  expect(await reserveUsage("owner", "interview", "free")).toBeNull();
  expect(counter.createMany).not.toHaveBeenCalled();
});
it("denies a lost conditional claim without refunding other reservations", async () => {
  counter.updateMany.mockResolvedValue({ count: 0 });
  expect(await reserveUsage("owner", "chat", "free")).toBeNull();
  expect(counter.updateMany).toHaveBeenCalledTimes(1);
  expect(counter.updateMany).toHaveBeenCalledWith({
    where: { userId: "owner", metric: "chat", period: "lifetime", count: { lt: 5 } },
    data: { count: { increment: 1 } },
  });
});
it("uses an atomic nonnegative predicate for legacy refunds", async () => {
  await refund("owner", "chat", "free");
  expect(counter.updateMany).toHaveBeenCalledWith({
    where: { userId: "owner", metric: "chat", period: "lifetime", count: { gt: 0 } },
    data: { count: { decrement: 1 } },
  });
});
