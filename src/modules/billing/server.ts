import "server-only";
import type { UsageSummary } from "./contracts";
import { readCurrentUsage, type UsageReadPorts } from "./application/readUsage";

export type { UsageReadPorts } from "./application/readUsage";

export interface BillingService {
  readUsage(expectedActorId?: string): Promise<UsageSummary | null>;
}

/** Host-only factory. No concrete infrastructure dependency or captured actor. */
export function createBillingService(ports: UsageReadPorts): BillingService {
  return Object.freeze({ readUsage: (expectedActorId?: string) => readCurrentUsage(ports, expectedActorId) });
}

export { createReservationService } from "./infrastructure/reservations";

export { createBillingPersistence } from "./infrastructure/entitlements";
