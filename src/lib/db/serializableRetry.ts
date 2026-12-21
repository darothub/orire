import { Prisma } from "@prisma/client";

function isRollbackState(state: unknown): boolean {
  return state === "40001" || state === "40P01";
}

/** The database must explicitly confirm that the transaction was aborted.
 * P2034 is Prisma's documented write-conflict/deadlock error. Prisma 7 may
 * also preserve PostgreSQL SQLSTATE in adapter metadata on a raw query or
 * commit error. The engine can also throw the raw DriverAdapterError from
 * COMMIT before mapping it to a Prisma request error. Only its structured
 * TransactionWriteConflict cause confirms an abort. A generic P2028, network
 * failure or unknown commit is never retried. */
export function isSerializableAbort(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
    if (!(error instanceof Error) || error.name !== "DriverAdapterError") return false;
    const cause = error.cause as { kind?: unknown; originalCode?: unknown } | undefined;
    // Do not match the error message: only the adapter's structured conflict
    // kind, with a matching SQLSTATE when one is supplied, is safe to replay.
    return cause?.kind === "TransactionWriteConflict" &&
      (cause.originalCode === undefined || isRollbackState(cause.originalCode));
  }
  if (error.code === "P2034") return true;
  const adapter = error.meta?.driverAdapterError as { cause?: { originalCode?: unknown } } | undefined;
  const state = adapter?.cause?.originalCode ?? error.meta?.code;
  return (error.code === "P2010" || error.code === "P2028") &&
    isRollbackState(state);
}

/** Retry only a database-confirmed aborted transaction. The entire callback
 * must consist of transactional database work, with no external side effects.
 * Re-read ownership and optimistic concurrency predicates on every attempt.
 */
export async function retrySerializable<T>(operation: () => Promise<T>): Promise<T> {
  // Concurrent approvals can collide repeatedly under Serializable isolation.
  // Retry only confirmed aborted transactions; optimistic predicates are re-read.
  const maxAttempts = 6;
  for (let attempt = 1; ; attempt++) {
    try {
      return await operation();
    } catch (error) {
      if (attempt >= maxAttempts || !isSerializableAbort(error)) throw error;
      await new Promise<void>(resolve => setTimeout(resolve, 25 * attempt * attempt + Math.floor(Math.random() * 40)));
    }
  }
}
