import "server-only";
import type { VerifiedActor } from "./contracts";
import { resolveVerifiedActor, resolveIdentity, type IdentityPorts, type IdentityState } from "./application/resolveVerifiedActor";

import { hostIdentityPorts } from "./infrastructure/ports";

export type { IdentityPorts } from "./application/resolveVerifiedActor";

export interface IdentityService {
  sessionIdentity(): Promise<IdentityState>;
  requireCanonicalUser(): Promise<VerifiedActor | null>;
}

/** Stateless factory; infrastructure and request state remain outside the module. */
export function createIdentityService(ports: IdentityPorts): IdentityService {
  return Object.freeze({
    sessionIdentity: () => resolveIdentity(ports),
    requireCanonicalUser: () => resolveVerifiedActor(ports),
  });
}

/** Infrastructure stays behind the public server entry. */
export function createHostIdentityService(synthetic = false): IdentityService {
  return createIdentityService(hostIdentityPorts(synthetic));
}
