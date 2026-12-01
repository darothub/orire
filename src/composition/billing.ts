import "server-only";
import { createBillingService } from "@/modules/billing/server";
import { usageReadPorts } from "./adapters/billingUsage";

/** Stateless host wiring; identity is resolved afresh on each invocation. */
export const billing = createBillingService(usageReadPorts);
