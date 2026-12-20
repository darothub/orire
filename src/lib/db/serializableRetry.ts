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
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || attempt >= maxAttempts) throw error;
      // PostgreSQL reports a serialization abort during a raw locking read as
      // SQLSTATE 40001 inside Prisma's raw-query error, rather than P2034.
      // Prisma 7's adapter preserves the original SQLSTATE in the nested
      // driver error, unlike the Prisma 6 engine's flat metadata.
      const driverError = error.meta?.driverAdapterError as { cause?: { originalCode?: unknown } } | undefined;
      const sqlState = driverError?.cause?.originalCode ?? error.meta?.code;
      const serializationAbort = error.code === "P2010" && (sqlState === "40001" || sqlState === "40P01");
      if (error.code !== "P2034" && !serializationAbort) throw error;
      await new Promise<void>(resolve => setTimeout(resolve, 20 * attempt + Math.floor(Math.random() * 20)));
    }
  }
}
