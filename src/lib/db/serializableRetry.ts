import { Prisma } from "@prisma/client";

/** Retry only a database-confirmed aborted transaction. The entire callback
 * must consist of transactional database work, with no external side effects.
 * Re-read ownership and optimistic concurrency predicates on every attempt.
 */
export async function retrySerializable<T>(operation: () => Promise<T>): Promise<T> {
  const maxAttempts = 3;
  for (let attempt = 1; ; attempt++) {
    try {
      return await operation();
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) ||
          error.code !== "P2034" || attempt >= maxAttempts) throw error;
      await new Promise<void>(resolve => setTimeout(resolve, 20 * attempt + Math.floor(Math.random() * 20)));
    }
  }
}
