import { describe, expect, it } from "vitest";
import { resolveAccountAccess, resolveVerifiedActor, type IdentityPorts } from "./resolveVerifiedActor";
const ports = (verified: boolean, email = "actor@example.test"): IdentityPorts => ({
  currentSession: async () => ({ userId: "actor", email: "actor@example.test" }),
  accountFor: async () => ({ email, verified }),
});
describe("session-bound access", () => {
  it("preserves current unverified browsing but denies verified access", async () => {
    await expect(resolveAccountAccess(ports(false))).resolves.toEqual({ state: "unverified", userId: "actor", email: "actor@example.test" });
    await expect(resolveVerifiedActor(ports(false))).resolves.toBeNull();
  });
  it("rejects stale sessions without disclosing the new account email", async () => {
    await expect(resolveAccountAccess(ports(true, "replacement@example.test"))).resolves.toEqual({ state: "unauthenticated" });
  });
  it("denies deleted accounts", async () => {
    await expect(resolveAccountAccess({ ...ports(true), accountFor: async () => null })).resolves.toEqual({ state: "unauthenticated" });
  });
});
