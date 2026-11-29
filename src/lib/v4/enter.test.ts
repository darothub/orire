import { describe, expect, it } from "vitest";
import { CLASSIC_COOKIE, SKIP_COOKIE } from "./cookies";
import { decideHome, enterTarget, hasSessionCookie } from "./enter";

const base = { search: "", v4On: true, cookieNames: ["authjs.session-token"] };

describe("hasSessionCookie", () => {
  it("accepts the Auth.js cookie in http, https and chunked forms only", () => {
    expect(hasSessionCookie(["authjs.session-token"])).toBe(true);
    expect(hasSessionCookie(["__Secure-authjs.session-token"])).toBe(true);
    expect(hasSessionCookie(["authjs.session-token.0", "authjs.session-token.1"])).toBe(true);
    expect(hasSessionCookie(["authjs.csrf-token", "orire_classic"])).toBe(false);
    expect(hasSessionCookie([])).toBe(false);
  });
});

describe("decideHome", () => {
  it("sends a signed-in browser to /enter", () => {
    expect(decideHome(base)).toBe("enter");
  });
  it("leaves anonymous visitors on the static landing page", () => {
    expect(decideHome({ ...base, cookieNames: ["theme"] })).toBe("pass");
  });
  it("does nothing while v4 is off", () => {
    expect(decideHome({ ...base, v4On: false })).toBe("pass");
  });
  it("respects the classic choice and a recent refusal", () => {
    expect(decideHome({ ...base, cookieNames: ["authjs.session-token", CLASSIC_COOKIE] })).toBe("pass");
    expect(decideHome({ ...base, cookieNames: ["authjs.session-token", SKIP_COOKIE] })).toBe("pass");
  });
  it("remembers ?classic=1 even when signed out or v4 is off", () => {
    expect(decideHome({ ...base, search: "?classic=1", cookieNames: [], v4On: false })).toBe("remember-classic");
  });
  it("keeps Stripe return queries going to /enter", () => {
    expect(decideHome({ ...base, search: "?billing=success&plan=pro" })).toBe("enter");
  });
});

describe("enterTarget", () => {
  it("goes to v4 (plan page after Stripe) when allowed, and back home otherwise", () => {
    expect(enterTarget(true, "")).toBe("/app");
    expect(enterTarget(true, "?billing=success")).toBe("/app/plan?billing=success");
    expect(enterTarget(false, "")).toBe("/");
    expect(enterTarget(false, "?billing=success")).toBe("/?billing=success");
  });
});
