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
