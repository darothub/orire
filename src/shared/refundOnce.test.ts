import { expect, it, vi } from "vitest";
import { refundOnce } from "./refundOnce";
it("shares concurrent and repeated refund calls", async () => {
  const refund = vi.fn(async () => {});
  const undo = refundOnce(refund);
  await Promise.all([undo(), undo(), undo()]);
  await undo();
  expect(refund).toHaveBeenCalledTimes(1);
});
it("permits retry after a rejected refund", async () => {
  const refund = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined);
  const undo = refundOnce(refund);
  await expect(undo()).rejects.toThrow("offline");
  await undo();
  expect(refund).toHaveBeenCalledTimes(2);
});
