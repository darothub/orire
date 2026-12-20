import { Prisma } from "@prisma/client";

/** The database must explicitly confirm that the transaction was aborted.
 * P2034 is Prisma's documented write-conflict/deadlock error. Prisma 7 may
 * also preserve PostgreSQL SQLSTATE in adapter metadata on a raw query or
 * commit error. A generic P2028, network failure or unknown commit is never
 * retried without an explicit rollback SQLSTATE. */
export function isSerializableAbort(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code === "P2034") return true;
  const adapter = error.meta?.driverAdapterError as { cause?: { originalCode?: unknown } } | undefined;
  const state = adapter?.cause?.originalCode ?? error.meta?.code;
  return (error.code === "P2010" || error.code === "P2028") &&
    (state === "40001" || state === "40P01");
}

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
      if (attempt >= maxAttempts || !isSerializableAbort(error)) throw error;
      await new Promise<void>(resolve => setTimeout(resolve, 20 * attempt + Math.floor(Math.random() * 20)));
    }
  }
}
