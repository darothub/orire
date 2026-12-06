import { beforeEach, describe, expect, it, vi } from "vitest";

const currentAccount = vi.fn();
vi.mock("@/composition/identity", () => ({ classicIdentity: { currentAccount: () => currentAccount() } }));
import { requireVerifiedAction, requireVerifiedUser } from "./guard";

describe("canonical Classic access gate", () => {
  beforeEach(() => currentAccount.mockReset());
  it("rejects unauthenticated, stale or deleted accounts with the existing 401 contract", async () => {
    currentAccount.mockResolvedValue({ state: "unauthenticated" });
    expect(await requireVerifiedUser("upload a CV")).toEqual({ ok: false, status: 401, code: "UNAUTHENTICATED", message: "Sign in to upload a CV." });
    expect(currentAccount).toHaveBeenCalledTimes(1);
    expect(await requireVerifiedAction("save")).toEqual({ ok: false, reason: "not-signed-in", message: "Sign in to save." });
  });
  it("preserves verification denial and action reason", async () => {
    currentAccount.mockResolvedValue({ state: "unverified", userId: "u1", email: "u1@example.test" });
    const message = "Verify your email to download your CV. Check your inbox for the verification link, or resend it from the banner.";
    expect(await requireVerifiedUser("download your CV")).toEqual({ ok: false, status: 403, code: "EMAIL_UNVERIFIED", message });
    expect(await requireVerifiedAction("save")).toMatchObject({ ok: false, reason: "email-unverified" });
  });
  it("allows only the resolved verified actor", async () => {
    currentAccount.mockResolvedValue({ state: "verified", userId: "u1", email: "u1@example.test" });
    expect(await requireVerifiedUser()).toEqual({ ok: true, userId: "u1" });
    expect(await requireVerifiedAction()).toEqual({ ok: true, userId: "u1" });
  });
  it("does not convert infrastructure failures into authorization", async () => {
    currentAccount.mockRejectedValue(new Error("storage unavailable"));
    await expect(requireVerifiedUser()).rejects.toThrow("storage unavailable");
  });
});
