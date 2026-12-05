import "server-only";
import { createIdentityService } from "@/modules/identity/server";
import { identityPorts } from "./adapters/identity";

/** Canonical verified identity, independent of product flags or billing. */
export const identity = createIdentityService(identityPorts);
