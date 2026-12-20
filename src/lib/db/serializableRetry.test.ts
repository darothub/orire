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
  it("retries a confirmed PostgreSQL serialization abort during a locking read only", async () => {
    const raw = (code: string) => new Prisma.PrismaClientKnownRequestError("Raw query failed", {
      code: "P2010", clientVersion: "test", meta: { code },
    });
    const operation = vi.fn().mockRejectedValueOnce(raw("40001")).mockResolvedValueOnce(false);
    await expect(retrySerializable(operation)).resolves.toBe(false);
    expect(operation).toHaveBeenCalledTimes(2);
    const invalid = vi.fn().mockRejectedValue(raw("42601"));
    await expect(retrySerializable(invalid)).rejects.toMatchObject({ code: "P2010" });
    expect(invalid).toHaveBeenCalledTimes(1);
  });
  it("recognizes the driver adapter's nested SQLSTATE without retrying unrelated raw errors", async () => {
    const raw = (originalCode: string) => new Prisma.PrismaClientKnownRequestError("Raw query failed", {
      code: "P2010", clientVersion: "test", meta: { driverAdapterError: { cause: { originalCode } } },
    });
    for (const code of ["40001", "40P01"]) {
      const operation = vi.fn().mockRejectedValueOnce(raw(code)).mockResolvedValueOnce("committed");
      await expect(retrySerializable(operation)).resolves.toBe("committed");
      expect(operation).toHaveBeenCalledTimes(2);
    }
    for (const code of ["42601", "23505", "08006"]) {
      const operation = vi.fn().mockRejectedValue(raw(code));
      await expect(retrySerializable(operation)).rejects.toMatchObject({ code: "P2010" });
      expect(operation).toHaveBeenCalledTimes(1);
    }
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
