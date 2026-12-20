import type { UsageSummary } from "../contracts";
export interface UsageReadPorts {
  currentUserId(): Promise<string | null>;
  usageFor(userId: string): Promise<UsageSummary>;
}
/** Display-only read: no client-selected identity, plan mutation or authorization decision. */
export async function readCurrentUsage(ports: UsageReadPorts, expectedActorId?: string): Promise<UsageSummary | null> {
  const userId = await ports.currentUserId();
  if (!userId || (expectedActorId !== undefined && expectedActorId !== userId)) return null;
  try {
    return await ports.usageFor(userId);
  } catch {
    return null;
  }
}
