import { Prisma } from "@prisma/client";

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/** Retry only a known rolled-back serializable transaction, never an ambiguous commit. */
export async function retrySerializableConflict<T>(
  transaction: () => Promise<T>,
  pause: (ms: number) => Promise<void> = sleep,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await transaction();
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2034" || attempt >= 2) throw error;
      await pause(20 * (attempt + 1));
    }
  }
}
