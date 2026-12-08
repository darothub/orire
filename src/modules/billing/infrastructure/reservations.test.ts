import { afterEach, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => {
  const ledger = { findUnique: vi.fn(), create: vi.fn(), updateMany: vi.fn() };
  const counter = { createMany: vi.fn(), updateMany: vi.fn() };
  const tx = { meterReservation: ledger, usageCounter: counter };
  return { ledger, counter, tx, transaction: vi.fn(async (work: (value: typeof tx) => Promise<unknown>) => work(tx)) };
});
vi.mock("@/lib/db/prisma", () => ({ prisma: { $transaction: m.transaction } }));
import { createReservationService } from "./reservations";
const service = createReservationService();
beforeEach(() => {
  vi.resetAllMocks();
  m.transaction.mockImplementation(async (work) => work(m.tx));
  m.ledger.findUnique.mockResolvedValue(null);
  m.ledger.updateMany.mockResolvedValue({ count: 1 });
  m.counter.updateMany.mockResolvedValue({ count: 1 });
});
afterEach(() => { vi.useRealTimers(); });
it("stores the original period and refunds it after month rollover", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-31T23:59:59Z"));
  expect(await service.reserve("owner", "coach", "pro", "id")).toEqual({ id: "id", userId: "owner", metric: "coach", period: "2026-12", replayed: false });
  expect(m.ledger.create).toHaveBeenCalledWith({ data: { id: "id", userId: "owner", metric: "coach", plan: "pro", period: "2026-12" } });
  vi.setSystemTime(new Date("2027-01-01T00:00:01Z"));
  m.ledger.findUnique.mockResolvedValue({ id: "id", userId: "owner", metric: "coach", period: "2026-12", state: "charged" });
  expect(await service.refund("owner", "id")).toBe(true);
  expect(m.counter.updateMany).toHaveBeenLastCalledWith({ where: { userId: "owner", metric: "coach", period: "2026-12", count: { gt: 0 } }, data: { count: { decrement: 1 } } });
});
it("replays a persisted reservation without touching the counter", async () => {
  m.ledger.findUnique.mockResolvedValue({ id: "id", userId: "owner", metric: "chat", plan: "free", period: "lifetime", state: "charged" });
  expect((await service.reserve("owner", "chat", "free", "id"))?.id).toBe("id");
  expect(m.counter.updateMany).not.toHaveBeenCalled();
  await expect(service.reserve("foreign", "chat", "free", "id")).rejects.toThrow("identity mismatch");
});
it("does not re-debit refunded reservations", async () => {
  m.ledger.findUnique.mockResolvedValue({ userId: "owner", metric: "chat", plan: "free", state: "refunded" });
  expect(await service.reserve("owner", "chat", "free", "id")).toBeNull();
  expect(m.counter.updateMany).not.toHaveBeenCalled();
});
it("denies excluded capabilities and cap losses without returning a reservation", async () => {
  expect(await service.reserve("owner", "interview", "free")).toBeNull();
  expect(m.ledger.create).not.toHaveBeenCalled();
  m.counter.updateMany.mockResolvedValue({ count: 0 });
  expect(await service.reserve("owner", "chat", "free")).toBeNull();
});
it("blocks wrong owners and duplicate refund claims", async () => {
  m.ledger.findUnique.mockResolvedValue({ userId: "owner", metric: "chat", period: "lifetime" });
  expect(await service.refund("foreign", "id")).toBe(false);
  expect(m.ledger.updateMany).not.toHaveBeenCalled();
  m.ledger.updateMany.mockResolvedValue({ count: 0 });
  expect(await service.refund("owner", "id")).toBe(false);
  expect(m.counter.updateMany).not.toHaveBeenCalled();
});
it("fails the transaction if a refund cannot decrement its original counter", async () => {
  m.ledger.findUnique.mockResolvedValue({ userId: "owner", metric: "chat", period: "lifetime" });
  m.counter.updateMany.mockResolvedValue({ count: 0 });
  await expect(service.refund("owner", "id")).rejects.toThrow("missing or empty");
});
it("re-reads a concurrent insert collision but propagates other storage failures", async () => {
  m.ledger.create.mockRejectedValueOnce({ code: "P2002" });
  m.ledger.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ userId: "owner", metric: "chat", plan: "free", period: "lifetime", state: "charged" });
  expect((await service.reserve("owner", "chat", "free", "id"))?.id).toBe("id");
  expect(m.counter.updateMany).not.toHaveBeenCalled();
  m.ledger.findUnique.mockRejectedValue(new Error("database unavailable"));
  await expect(service.reserve("owner", "chat", "free", "id")).rejects.toThrow("database unavailable");
});
