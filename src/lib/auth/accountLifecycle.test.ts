import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => {
  const tx = { user: { findUnique: vi.fn(), delete: vi.fn() }, magicLinkToken: { deleteMany: vi.fn() } };
  return { tx, transaction: vi.fn(async (work: (value: typeof tx) => Promise<unknown>) => work(tx)) };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db/prisma", () => ({ prisma: { $transaction: mocks.transaction } }));
import { eraseCurrentAccount } from "./accountLifecycle";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.transaction.mockImplementation(async work => work(mocks.tx));
  mocks.tx.user.findUnique.mockResolvedValue({ email: "owner@example.test" });
  mocks.tx.user.delete.mockResolvedValue({});
  mocks.tx.magicLinkToken.deleteMany.mockResolvedValue({ count: 1 });
});
it("revokes email-scoped magic links and deletes the current account atomically", async () => {
  await expect(eraseCurrentAccount("owner", "owner@example.test")).resolves.toBe(true);
  expect(mocks.tx.magicLinkToken.deleteMany).toHaveBeenCalledWith({ where: { email: "owner@example.test" } });
  expect(mocks.tx.user.delete).toHaveBeenCalledWith({ where: { id: "owner" } });
  expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
});
it("rejects stale or missing accounts before mutation", async () => {
  mocks.tx.user.findUnique.mockResolvedValueOnce({ email: "changed@example.test" }).mockResolvedValueOnce(null);
  await expect(eraseCurrentAccount("owner", "owner@example.test")).resolves.toBe(false);
  await expect(eraseCurrentAccount("owner", "owner@example.test")).resolves.toBe(false);
  expect(mocks.tx.magicLinkToken.deleteMany).not.toHaveBeenCalled();
  expect(mocks.tx.user.delete).not.toHaveBeenCalled();
});
it("propagates deletion errors so token revocation rolls back", async () => {
  mocks.tx.user.delete.mockRejectedValue(new Error("storage unavailable"));
  await expect(eraseCurrentAccount("owner", "owner@example.test")).rejects.toThrow("storage unavailable");
});
