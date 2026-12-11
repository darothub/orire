import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { mergeFacts, sanitizeFacts } from "@/lib/tailor/facts";
import { documentTransaction } from "./activeDocument";

export async function loadFacts(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { factLedger: true } });
  return sanitizeFacts(user?.factLedger);
}

export async function mergeFactLedger(userId: string, input: unknown): Promise<void> {
  const incoming = sanitizeFacts(input);
  await documentTransaction(async (tx) => {
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { factLedger: true } });
    const merged = mergeFacts(sanitizeFacts(user.factLedger), incoming);
    await tx.user.update({
      where: { id: userId },
      data: { factLedger: merged as unknown as Prisma.InputJsonValue },
    });
  });
}
