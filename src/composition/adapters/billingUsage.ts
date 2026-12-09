import "server-only";
import { classicIdentity } from "../identity";
import { billingPersistence } from "../billingPersistence";
import type { UsageReadPorts } from "@/modules/billing/server";

/** Host supplies current identity; the billing module owns usage calculation. */
export const usageReadPorts: UsageReadPorts = {
  async currentUserId() {
    const state = await classicIdentity.sessionIdentity();
    return state.status === "unauthenticated" ? null : state.userId;
  },
  usageFor: billingPersistence.getDisplayUsage,
};
