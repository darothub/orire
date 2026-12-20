"use server";

import { auth } from "@/lib/auth/auth";
import { requireVerifiedAction } from "@/lib/auth/guard";
import { documents } from "@/composition/documents";
import type { Fact } from "@/lib/tailor/facts";

/** The signed-in user's fact ledger, or null when signed out. */
export async function loadFactLedger(expectedActorId?: string): Promise<Fact[] | null> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId || (expectedActorId !== undefined && expectedActorId !== userId)) return null;
  return documents.loadFacts(userId);
}

/**
 * Save the ledger. The server merges with what it already holds so a stale
 * device cannot erase facts or resurrect deleted ones.
 */
export async function saveFactLedger(input: Fact[], expectedActorId?: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  const gate = await requireVerifiedAction("save your verified facts");
  if (!gate.ok) return { ok: false, reason: gate.reason };
  if (expectedActorId !== undefined && expectedActorId !== gate.userId) return { ok: false, reason: "account-changed" };
  await documents.mergeFactLedger(gate.userId, input);
  return { ok: true };
}
