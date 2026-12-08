import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ reserve: vi.fn(), refund: vi.fn(), updateMany: vi.fn() }));
vi.mock("@/composition/billingReservations", () => ({ billingReservations: { reserve: mocks.reserve, refund: mocks.refund } }));
vi.mock("@/lib/db/prisma", () => ({ prisma: { usageCounter: { updateMany: mocks.updateMany } } }));
import { reserveUsage, refund } from "./entitlement";
beforeEach(() => { vi.resetAllMocks(); });
it("delegates reservation and persisted refund identity to the billing facade", async () => {
  mocks.reserve.mockResolvedValue({ id: "stored-id" });
  mocks.refund.mockResolvedValue(true);
  const undo = await reserveUsage("owner", "chat", "free");
  expect(mocks.reserve).toHaveBeenCalledWith("owner", "chat", "free");
  await Promise.all([undo!(), undo!()]);
  expect(mocks.refund).toHaveBeenCalledTimes(1);
  expect(mocks.refund).toHaveBeenCalledWith("owner", "stored-id");
});
it("returns denial without a refund callback", async () => {
  mocks.reserve.mockResolvedValue(null);
  expect(await reserveUsage("owner", "chat", "free")).toBeNull();
  expect(mocks.refund).not.toHaveBeenCalled();
});
it("legacy refunds retain the positive-count predicate", async () => {
  await refund("owner", "chat", "free");
  expect(mocks.updateMany).toHaveBeenCalledWith({ where: { userId: "owner", metric: "chat", period: "lifetime", count: { gt: 0 } }, data: { count: { decrement: 1 } } });
});
