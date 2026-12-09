import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ processed: vi.fn(), account: vi.fn(), update: vi.fn(), process: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {
  processedWebhookEvent: { findUnique: m.processed }, entitlement: { findUnique: m.account },
} }));
vi.mock("./webhookDedupe", () => ({ processWebhookEvent: m.process }));
import { reconcileSubscription } from "./reconciliation";
const snapshot = { plan: "pro" as const, status: "active", stripeSubscriptionId: "sub", currentPeriodEnd: null };
beforeEach(() => {
  vi.resetAllMocks();
  m.processed.mockResolvedValue(null);
  m.account.mockResolvedValue({ userId: "owner", billingRevision: 0 });
  m.update.mockResolvedValue({ count: 1 });
  m.process.mockImplementation(async (_id, _type, apply) => { await apply({ entitlement: { updateMany: m.update } }); return { claimed: true }; });
});
it("does not fetch provider state for a committed duplicate", async () => {
  m.processed.mockResolvedValue({ id: "event" });
  const load = vi.fn();
  expect(await reconcileSubscription("event", "updated", "customer", load)).toEqual({ claimed: false });
  expect(load).not.toHaveBeenCalled();
});
it("does not permanently claim unlinked or failed provider observations", async () => {
  const load = vi.fn(async () => snapshot);
  m.account.mockResolvedValueOnce(null);
  await expect(reconcileSubscription("event", "updated", "customer", load)).rejects.toThrow("not linked");
  expect(load).not.toHaveBeenCalled();
  load.mockRejectedValueOnce(new Error("provider unavailable"));
  await expect(reconcileSubscription("event", "updated", "customer", load)).rejects.toThrow("provider unavailable");
  expect(m.process).not.toHaveBeenCalled();
});
it("bounds conflicts and refetches rather than reusing stale observations", async () => {
  m.update.mockResolvedValue({ count: 0 });
  const load = vi.fn(async () => snapshot);
  await expect(reconcileSubscription("event", "updated", "customer", load)).rejects.toThrow("busy");
  expect(load).toHaveBeenCalledTimes(4);
  expect(m.account).toHaveBeenCalledTimes(4);
});
it("includes owner, customer and revision in the atomic update predicate", async () => {
  await reconcileSubscription("event", "updated", "customer", async () => snapshot);
  expect(m.update).toHaveBeenCalledWith({ where: { userId: "owner", stripeCustomerId: "customer", billingRevision: 0 }, data: { ...snapshot, billingRevision: { increment: 1 } } });
});
