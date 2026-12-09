import "server-only";
import { createBillingPersistence } from "@/modules/billing/server";

export const billingPersistence = createBillingPersistence();
