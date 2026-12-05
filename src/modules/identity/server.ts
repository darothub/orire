import "server-only";
import type { VerifiedActor } from "./contracts";
import { resolveVerifiedActor, type IdentityPorts } from "./application/resolveVerifiedActor";

export type { IdentityPorts } from "./application/resolveVerifiedActor";

export interface IdentityService {
  requireCanonicalUser(): Promise<VerifiedActor | null>;
}

/** Stateless factory; infrastructure and request state remain outside the module. */
export function createIdentityService(ports: IdentityPorts): IdentityService {
  return Object.freeze({ requireCanonicalUser: () => resolveVerifiedActor(ports) });
}
