import { describe, expect, it, vi } from "vitest";
import { resolveVerifiedActor, resolveIdentity, type IdentityPorts } from "./resolveVerifiedActor";

const session = { userId: "actor", email: "Actor@Example.test" };
const account = { email: " actor@example.test ", verified: true };
function ports(overrides: Partial<IdentityPorts> = {}): IdentityPorts {
  return { currentSession: async () => session, accountFor: async () => account, ...overrides };
}

describe("canonical verified actor", () => {
  it("rejects absent or incomplete sessions without touching storage", async () => {
    for (const value of [null, { userId: null, email: session.email }, { userId: "", email: session.email }, { userId: " ", email: session.email }, { userId: "actor", email: null }, { userId: "actor", email: " " }]) {
      const accountFor = vi.fn();
      await expect(resolveVerifiedActor(ports({ currentSession: async () => value, accountFor }))).resolves.toBeNull();
      expect(accountFor).not.toHaveBeenCalled();
    }
  });
  it("uses only the session actor and returns a normalized minimal DTO", async () => {
    const accountFor = vi.fn(async () => ({ ...account, passwordHash: "not returned" }));
    await expect(resolveVerifiedActor(ports({ accountFor }))).resolves.toEqual({ userId: "actor", email: "actor@example.test" });
    expect(accountFor).toHaveBeenCalledTimes(1);
    expect(accountFor).toHaveBeenCalledWith("actor");
  });
  it("denies deleted, unverified, missing-email and stale-email accounts", async () => {
    for (const value of [null, { ...account, verified: false }, { ...account, email: null }, { ...account, email: " " }, { ...account, email: "changed@example.test" }]) {
      await expect(resolveVerifiedActor(ports({ accountFor: async () => value }))).resolves.toBeNull();
    }
  });
  it("rechecks account state on every invocation", async () => {
    const accountFor = vi.fn<IdentityPorts["accountFor"]>().mockResolvedValueOnce(account).mockResolvedValueOnce(null);
    const dependencies = ports({ accountFor });
    await expect(resolveVerifiedActor(dependencies)).resolves.toMatchObject({ userId: "actor" });
    await expect(resolveVerifiedActor(dependencies)).resolves.toBeNull();
    expect(accountFor).toHaveBeenCalledTimes(2);
  });
  it("keeps concurrent actors isolated", async () => {
    const accountFor = vi.fn(async (id: string) => ({ email: id + "@example.test", verified: true }));
    const first = ports({ currentSession: async () => ({ userId: "a", email: "a@example.test" }), accountFor });
    const second = ports({ currentSession: async () => ({ userId: "b", email: "b@example.test" }), accountFor });
    await expect(Promise.all([resolveVerifiedActor(first), resolveVerifiedActor(second)])).resolves.toEqual([
      { userId: "a", email: "a@example.test" }, { userId: "b", email: "b@example.test" },
    ]);
  });
  it("propagates infrastructure errors rather than granting access", async () => {
    const accountFor = vi.fn();
    await expect(resolveVerifiedActor(ports({ currentSession: async () => { throw new Error("session unavailable"); }, accountFor }))).rejects.toThrow("session unavailable");
    expect(accountFor).not.toHaveBeenCalled();
    await expect(resolveVerifiedActor(ports({ accountFor: async () => { throw new Error("storage unavailable"); } }))).rejects.toThrow("storage unavailable");
  });
});

describe("session identity shared by Classic gates and billing reads", () => {
  it("keeps unverified browsing separate from write access", async () => {
    const dependencies = ports({ accountFor: async () => ({ ...account, verified: false }) });
    await expect(resolveIdentity(dependencies)).resolves.toEqual({ status: "unverified", userId: "actor", email: "actor@example.test" });
    await expect(resolveVerifiedActor(dependencies)).resolves.toBeNull();
  });
  it("treats changed or deleted accounts as signed out for every caller", async () => {
    for (const value of [null, { ...account, email: "other@example.test" }]) {
      await expect(resolveIdentity(ports({ accountFor: async () => value }))).resolves.toEqual({ status: "unauthenticated" });
    }
  });
});
