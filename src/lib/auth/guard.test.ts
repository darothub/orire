import { beforeEach, describe, expect, it, vi } from "vitest";

const sessionIdentity = vi.fn();
vi.mock("@/composition/identity", () => ({ classicIdentity: { sessionIdentity: () => sessionIdentity() } }));

import { requireVerifiedAction, requireVerifiedUser } from "./guard";

describe("requireVerifiedUser", () => {
  beforeEach(() => {
    sessionIdentity.mockReset();
  });

  it("rejects signed-out callers with 401 + UNAUTHENTICATED", async () => {
    sessionIdentity.mockResolvedValue({ status: "unauthenticated" });
    const gate = await requireVerifiedUser("upload a CV");
    expect(gate).toEqual({
      ok: false,
      status: 401,
      code: "UNAUTHENTICATED",
      message: "Sign in to upload a CV.",
    });
  });

  it("rejects unverified accounts with 403 + EMAIL_UNVERIFIED", async () => {
    sessionIdentity.mockResolvedValue({ status: "unverified", userId: "u1", email: "a@b.co" });
    const gate = await requireVerifiedUser("download your CV");
    expect(gate).toEqual({
      ok: false,
      status: 403,
      code: "EMAIL_UNVERIFIED",
      message:
        "Verify your email to download your CV. Check your inbox for the verification link, or resend it from the banner.",
    });
  });

  it("allows verified users", async () => {
    sessionIdentity.mockResolvedValue({ status: "verified", userId: "u1", email: "a@b.co" });
    await expect(requireVerifiedUser()).resolves.toEqual({ ok: true, userId: "u1" });
  });
});

describe("requireVerifiedAction", () => {
  beforeEach(() => {
    sessionIdentity.mockReset();
  });

  it("maps codes to action reasons", async () => {
    sessionIdentity.mockResolvedValue({ status: "unauthenticated" });
    await expect(requireVerifiedAction("save")).resolves.toMatchObject({
      ok: false,
      reason: "not-signed-in",
    });

    sessionIdentity.mockResolvedValue({ status: "unverified", userId: "u2", email: "a@b.co" });
    await expect(requireVerifiedAction("save")).resolves.toMatchObject({
      ok: false,
      reason: "email-unverified",
    });

    sessionIdentity.mockResolvedValue({ status: "verified", userId: "u2", email: "a@b.co" });
    await expect(requireVerifiedAction("save")).resolves.toEqual({ ok: true, userId: "u2" });
  });
});
