import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => {
  const tx = { magicLinkToken: { findUnique: vi.fn(), deleteMany: vi.fn() }, user: { upsert: vi.fn(), update: vi.fn() } };
  return { tx, transaction: vi.fn(async (work: (value: typeof tx) => Promise<unknown>) => work(tx)) };
});
vi.mock("@/lib/db/prisma", () => ({ prisma: { $transaction: mocks.transaction } }));
import { exchangeMagicLink } from "./magic";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.transaction.mockImplementation(async work => work(mocks.tx));
  mocks.tx.magicLinkToken.findUnique.mockResolvedValue({ id: "token", email: "owner@example.test", expiresAt: new Date(Date.now() + 60000) });
  mocks.tx.magicLinkToken.deleteMany.mockResolvedValue({ count: 1 });
  mocks.tx.user.upsert.mockResolvedValue({ id: "owner", email: "owner@example.test", name: null, image: null, emailVerified: null });
  mocks.tx.user.update.mockResolvedValue({});
});
it("claims and verifies the account in the same serializable transaction", async () => {
  await expect(exchangeMagicLink("raw")).resolves.toEqual({ id: "owner", email: "owner@example.test", name: null, image: null });
  expect(mocks.tx.user.update).toHaveBeenCalledWith({ where: { id: "owner" }, data: { emailVerified: expect.any(Date) } });
  expect(mocks.transaction).toHaveBeenCalledTimes(1);
  expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
});
it("does not create or verify an account when token claim is lost", async () => {
  mocks.tx.magicLinkToken.deleteMany.mockResolvedValue({ count: 0 });
  await expect(exchangeMagicLink("raw")).resolves.toBeNull();
  expect(mocks.tx.user.upsert).not.toHaveBeenCalled();
  expect(mocks.tx.user.update).not.toHaveBeenCalled();
});
it("propagates a failed account write to roll back the claim", async () => {
  mocks.tx.user.update.mockRejectedValue(new Error("storage unavailable"));
  await expect(exchangeMagicLink("raw")).rejects.toThrow("storage unavailable");
});
