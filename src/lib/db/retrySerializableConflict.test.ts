import { Prisma } from "@prisma/client";
import { expect, it, vi } from "vitest";
import { retrySerializableConflict } from "./retrySerializableConflict";

const prismaError = (code: string) => new Prisma.PrismaClientKnownRequestError("Synthetic transaction failure", { code, clientVersion: "test" });

it("reexecutes the entire rolled-back transaction and returns the committed result", async () => {
  const operation = vi.fn<() => Promise<string>>()
    .mockRejectedValueOnce(prismaError("P2034")).mockResolvedValueOnce("committed");
  const pause = vi.fn(async () => {});
  expect(await retrySerializableConflict(operation, pause)).toBe("committed");
  expect(operation).toHaveBeenCalledTimes(2);
  expect(pause).toHaveBeenCalledWith(20);
});

it("bounds repeated serialization failures and does not retry ambiguous failures", async () => {
  const conflict = prismaError("P2034");
  const repeated = vi.fn<() => Promise<never>>().mockRejectedValue(conflict);
  const pause = vi.fn(async () => {});
  await expect(retrySerializableConflict(repeated, pause)).rejects.toBe(conflict);
  expect(repeated).toHaveBeenCalledTimes(3);
  const unknown = prismaError("P2028");
  const ambiguous = vi.fn<() => Promise<never>>().mockRejectedValue(unknown);
  await expect(retrySerializableConflict(ambiguous, pause)).rejects.toBe(unknown);
  expect(ambiguous).toHaveBeenCalledTimes(1);
});

it("retries explicit PostgreSQL aborts at query or commit, but never ambiguous commit failures", async () => {
  for (const code of ["P2010", "P2028"]) {
    for (const originalCode of ["40001", "40P01"]) {
      const confirmed = new Prisma.PrismaClientKnownRequestError("Transaction aborted", {
        code, clientVersion: "test", meta: { driverAdapterError: { cause: { originalCode } } },
      });
      const operation = vi.fn<() => Promise<string>>().mockRejectedValueOnce(confirmed).mockResolvedValueOnce("committed");
      expect(await retrySerializableConflict(operation, async () => {})).toBe("committed");
      expect(operation).toHaveBeenCalledTimes(2);
    }
    const ambiguous = new Prisma.PrismaClientKnownRequestError("Connection lost during commit", {
      code, clientVersion: "test", meta: { driverAdapterError: { cause: { originalCode: "08006" } } },
    });
    const operation = vi.fn<() => Promise<string>>().mockRejectedValue(ambiguous);
    await expect(retrySerializableConflict(operation, async () => {})).rejects.toBe(ambiguous);
    expect(operation).toHaveBeenCalledTimes(1);
  }
});
