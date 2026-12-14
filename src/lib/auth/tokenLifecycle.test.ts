import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => {
  const tokens = () => ({ findUnique: vi.fn(), deleteMany: vi.fn(), create: vi.fn() });
  const tx = { passwordResetToken: tokens(), emailVerificationToken: tokens(), user: { update: vi.fn() } };
  return { tx, transaction: vi.fn(async (work: (value: typeof tx) => Promise<unknown>) => work(tx)) };
});
vi.mock("@/lib/db/prisma", () => ({ prisma: { $transaction: mocks.transaction } }));
import { resetPassword } from "./reset";
import { consumeEmailVerificationToken } from "./verify";

beforeEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
  for (const token of [mocks.tx.passwordResetToken, mocks.tx.emailVerificationToken]) {
    token.findUnique.mockReset().mockResolvedValue({ id: "token", userId: "owner", expiresAt: new Date(Date.now() + 60_000) });
    token.deleteMany.mockReset().mockResolvedValue({ count: 1 });
  }
  mocks.tx.user.update.mockReset().mockResolvedValue({});
});

it("changes credentials only after winning the claim inside the same transaction", async () => {
  await expect(resetPassword("raw", "hashed-password")).resolves.toBe(true);
  expect(mocks.tx.user.update).toHaveBeenCalledWith({ where: { id: "owner" }, data: { passwordHash: "hashed-password", sessionVersion: { increment: 1 } } });
  expect(mocks.tx.passwordResetToken.deleteMany).toHaveBeenLastCalledWith({ where: { userId: "owner" } });
  expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
});

it("denies lost claims before either identity mutation", async () => {
  mocks.tx.passwordResetToken.deleteMany.mockResolvedValue({ count: 0 });
  mocks.tx.emailVerificationToken.deleteMany.mockResolvedValue({ count: 0 });
  await expect(resetPassword("raw", "hash")).resolves.toBe(false);
  await expect(consumeEmailVerificationToken("raw")).resolves.toBeNull();
  expect(mocks.tx.user.update).not.toHaveBeenCalled();
});

it("rejects tokens at the exact expiry boundary", async () => {
  const now = new Date();
  vi.useFakeTimers();
  vi.setSystemTime(now);
  for (const token of [mocks.tx.passwordResetToken, mocks.tx.emailVerificationToken]) {
    token.findUnique.mockResolvedValue({ id: "token", userId: "owner", expiresAt: now });
  }
  await expect(resetPassword("raw", "hash")).resolves.toBe(false);
  await expect(consumeEmailVerificationToken("raw")).resolves.toBeNull();
  expect(mocks.tx.user.update).not.toHaveBeenCalled();
  vi.useRealTimers();
});

it("propagates mutation failures to roll back the token claim", async () => {
  mocks.tx.user.update.mockRejectedValue(new Error("database unavailable"));
  await expect(resetPassword("raw", "hash")).rejects.toThrow("database unavailable");
  await expect(consumeEmailVerificationToken("raw")).rejects.toThrow("database unavailable");
});
