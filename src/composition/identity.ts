import "server-only";
import { createHostIdentityService } from "@/modules/identity/server";

/** Strict canonical resolution never accepts synthetic accounts. */
export const identity = createHostIdentityService();
/** Preserve the existing UUID-scoped Classic Playwright compatibility at host composition. */
export const classicIdentity = createHostIdentityService(true);
