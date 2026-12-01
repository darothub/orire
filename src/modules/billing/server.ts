import "server-only";
import type { UsageSummary } from "./contracts";
import { readCurrentUsage } from "./application/readUsage";
import { usageReadPorts } from "./infrastructure/usage";

/** Public server facade: callers cannot select an account or alter entitlements. */
export async function readBillingUsage(): Promise<UsageSummary | null> {
  return readCurrentUsage(usageReadPorts);
}
