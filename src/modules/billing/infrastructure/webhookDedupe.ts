import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";

/** Commit the ledger and all entitlement mutations together, or roll back both. */
export async function processWebhookEvent(
  id: string,
  type: string,
  apply: (tx: Prisma.TransactionClient) => Promise<void>,
): Promise<{ claimed: boolean }> {
  let duplicate = false;
  try {
    await prisma.$transaction(async (tx) => {
      try {
        await tx.processedWebhookEvent.create({ data: { id, type } });
      } catch (error) {
        duplicate = (error as { code?: string })?.code === "P2002";
        throw error;
      }
      await apply(tx);
    });
    return { claimed: true };
  } catch (error) {
    if (duplicate) return { claimed: false };
    throw error;
  }
}
