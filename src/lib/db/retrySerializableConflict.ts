import { isSerializableAbort } from "./serializableRetry";

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms + Math.floor(Math.random() * 20)));

/** Retry only a known rolled-back serializable transaction, never an ambiguous commit. */
export async function retrySerializableConflict<T>(
  transaction: () => Promise<T>,
  pause: (ms: number) => Promise<void> = sleep,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await transaction();
    } catch (error) {
      if (attempt >= 2 || !isSerializableAbort(error)) throw error;
      await pause(20 * (attempt + 1));
    }
  }
}
