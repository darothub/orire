import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => {
  const create = vi.fn();
  const tx = { processedWebhookEvent: { create } };
  return { create, tx, transaction: vi.fn(async (apply: (value: typeof tx) => Promise<void>) => apply(tx)) };
});
vi.mock("@/lib/db/prisma", () => ({ prisma: { $transaction: mocks.transaction } }));
import { processWebhookEvent } from "./webhookDedupe";
beforeEach(() => { mocks.create.mockReset(); mocks.transaction.mockClear(); });
it("applies a fresh event using the claim's transaction", async () => {
  const apply = vi.fn();
  await expect(processWebhookEvent("evt_1", "updated", apply)).resolves.toEqual({ claimed: true });
  expect(mocks.create).toHaveBeenCalledWith({ data: { id: "evt_1", type: "updated" } });
  expect(apply).toHaveBeenCalledWith(mocks.tx);
});
it("skips a duplicate claim without applying it", async () => {
  mocks.create.mockRejectedValue({ code: "P2002" });
  const apply = vi.fn();
  await expect(processWebhookEvent("evt_1", "updated", apply)).resolves.toEqual({ claimed: false });
  expect(apply).not.toHaveBeenCalled();
});
it("propagates handler unique violations instead of classifying them as duplicates", async () => {
  await expect(processWebhookEvent("evt_1", "updated", async () => { throw { code: "P2002" }; })).rejects.toEqual({ code: "P2002" });
});
it("propagates storage failures so the transaction rolls back and delivery retries", async () => {
  mocks.create.mockRejectedValue(new Error("database unavailable"));
  await expect(processWebhookEvent("evt_1", "updated", vi.fn())).rejects.toThrow("database unavailable");
  mocks.create.mockResolvedValue({});
  await expect(processWebhookEvent("evt_1", "updated", async () => { throw new Error("mutation failed"); })).rejects.toThrow("mutation failed");
});
