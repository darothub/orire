import "server-only";
import { identity } from "../identity";
import { getUsageSummary } from "@/lib/entitlement/entitlement";
import type { UsageReadPorts } from "@/modules/billing/server";

/** Host-owned transitional adapter: preserves the existing session and usage policy. */
export const usageReadPorts: UsageReadPorts = {
  async currentUserId() {
    const account = await identity.currentAccount();
    return account.state === "unauthenticated" ? null : account.userId;
  },
  async usageFor(userId) {
    const { isE2eBypassUser } = await import("@/lib/e2e/bypass");
    if (isE2eBypassUser(userId)) {
      return {
        plan: "career",
        metrics: {
          refine: { used: 0, cap: null, remaining: null, scope: "monthly" },
          simulate: { used: 0, cap: null, remaining: null, scope: "monthly" },
          download: { used: 0, cap: null, remaining: null, scope: "monthly" },
          coach: { used: 0, cap: null, remaining: null, scope: "monthly" },
          chat: { used: 0, cap: null, remaining: null, scope: "lifetime" },
          interview: { used: 0, cap: null, remaining: null, scope: "lifetime" },
        },
      };
    }
    return getUsageSummary(userId);
  },
};
