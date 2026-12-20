"use server";

import { billing } from "@/composition/billing";
import type { UsageSummary } from "@/modules/billing/contracts";

/** Existing transport for the signed-in user's display-only usage snapshot. */
export async function readUsage(expectedActorId?: string): Promise<UsageSummary | null> {
  return billing.readUsage(expectedActorId);
}
