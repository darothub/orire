import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { retrySerializable } from "./serializableRetry";

function error(code: string) {
  return new Prisma.PrismaClientKnownRequestError("Synthetic database error", { code, clientVersion: "test" });
}

describe("serializable transaction retry", () => {
  it("returns a successful result without retrying", async () => {
    const operation = vi.fn().mockResolvedValue({ id: "revision" });
    await expect(retrySerializable(operation)).resolves.toEqual({ id: "revision" });
    expect(operation).toHaveBeenCalledTimes(1);
  });
  it("retries the entire aborted transaction and returns newly evaluated business outcome", async () => {
    const operation = vi.fn().mockRejectedValueOnce(error("P2034")).mockResolvedValueOnce({ status: 409 });
    await expect(retrySerializable(operation)).resolves.toEqual({ status: 409 });
    expect(operation).toHaveBeenCalledTimes(2);
  });
  it("stops after three attempts and propagates the final conflict", async () => {
    const conflict = error("P2034");
    const operation = vi.fn().mockRejectedValue(conflict);
    await expect(retrySerializable(operation)).rejects.toBe(conflict);
    expect(operation).toHaveBeenCalledTimes(3);
  });
  it("does not retry uniqueness errors, ambiguous connection failures or arbitrary errors", async () => {
    for (const failure of [error("P2002"), error("P2028"), new Error("Unexpected failure"), { code: "P2034" }]) {
      const operation = vi.fn().mockRejectedValue(failure);
      await expect(retrySerializable(operation)).rejects.toBe(failure);
      expect(operation).toHaveBeenCalledTimes(1);
    }
  });
});
