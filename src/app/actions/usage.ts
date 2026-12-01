"use server";

import { readBillingUsage } from "@/modules/billing/server";
import type { UsageSummary } from "@/modules/billing/contracts";

/** Existing transport for the signed-in user's display-only usage snapshot. */
export async function readUsage(): Promise<UsageSummary | null> {
  return readBillingUsage();
}
