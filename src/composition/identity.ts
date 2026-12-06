import "server-only";
import { createIdentityService } from "@/modules/identity/server";
import { identityPorts, classicIdentityPorts } from "./adapters/identity";

/** Strict identity never inherits the synthetic Classic test exception. */
export const identity = createIdentityService(identityPorts);
/** Transitional Classic adapter preserves only the existing hermetic test policy. */
export const classicIdentity = createIdentityService(classicIdentityPorts);
