import "server-only";
import { createReservationService } from "@/modules/billing/server";

/** Host-only. Callers supply the authenticated actor; no client refund endpoint. */
export const billingReservations = createReservationService();
