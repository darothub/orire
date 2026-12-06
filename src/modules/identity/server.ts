import "server-only";
import type { AccountAccess, VerifiedActor } from "./contracts";
import { resolveAccountAccess, resolveVerifiedActor, type IdentityPorts } from "./application/resolveVerifiedActor";
export type { IdentityPorts } from "./application/resolveVerifiedActor";
export interface IdentityService {
  requireCanonicalUser(): Promise<VerifiedActor | null>;
  currentAccount(): Promise<AccountAccess>;
}
export function createIdentityService(ports: IdentityPorts): IdentityService {
  return Object.freeze({
    requireCanonicalUser: () => resolveVerifiedActor(ports),
    currentAccount: () => resolveAccountAccess(ports),
  });
}
