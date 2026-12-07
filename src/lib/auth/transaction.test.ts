import { beforeEach, expect, it, vi } from "vitest";
const transaction = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db/prisma", () => ({ prisma: { $transaction: transaction } }));
import { identityTransaction } from "./transaction";
beforeEach(() => { transaction.mockReset(); });
it("retries serialization conflicts and preserves the transaction boundary", async () => {
  transaction.mockRejectedValueOnce({ code: "P2034" }).mockResolvedValueOnce("claimed");
  const work = vi.fn();
  await expect(identityTransaction(work)).resolves.toBe("claimed");
  expect(transaction).toHaveBeenCalledTimes(2);
  expect(transaction).toHaveBeenLastCalledWith(work, { isolationLevel: "Serializable" });
});
it("bounds retries and propagates storage failures", async () => {
  transaction.mockRejectedValue({ code: "P2034" });
  await expect(identityTransaction(vi.fn())).rejects.toEqual({ code: "P2034" });
  expect(transaction).toHaveBeenCalledTimes(4);
  transaction.mockReset();
  const failure = { code: "P1001", message: "storage unavailable" };
  transaction.mockRejectedValue(failure);
  await expect(identityTransaction(vi.fn())).rejects.toEqual(failure);
  expect(transaction).toHaveBeenCalledTimes(1);
});
