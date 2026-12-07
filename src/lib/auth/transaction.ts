import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";

/** Retry only serialization conflicts; storage failures must reach the caller. */
export async function identityTransaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(work, { isolationLevel: "Serializable" });
    } catch (error) {
      if (attempt >= 3 || (error as { code?: string })?.code !== "P2034") throw error;
    }
  }
}
