import { describe, expect, it, vi, afterEach } from "vitest";
import { v4EmailAllowed, v4Enabled, v4RolloutMode } from "./flags";

afterEach(() => vi.unstubAllEnvs());

describe("v4 release switches", () => {
  it.each(["off", "beta", "public", "", "invalid"])("master switch overrides %s", mode => {
    expect(v4RolloutMode("false", mode)).toBe("off");
    expect(v4Enabled("false", mode)).toBe(false);
  });
  it("defaults to beta for existing enabled deployments, never public", () => {
    vi.stubEnv("ORIRE_V4_ROLLOUT_MODE", undefined);
    expect(v4RolloutMode("true")).toBe("beta");
    expect(v4RolloutMode("true", "")).toBe("off");
    expect(v4RolloutMode("true", "invalid")).toBe("off");
    expect(v4RolloutMode("TRUE", "public")).toBe("off");
  });
  it("fails closed for missing or blank beta lists", () => {
    vi.stubEnv("ORIRE_V4_BETA_EMAILS", undefined);
    expect(v4EmailAllowed("a@b.co", undefined, "beta")).toBe(false);
    expect(v4EmailAllowed("a@b.co", " , ", "beta")).toBe(false);
  });
  it("allows only exact normalized beta identities", () => {
    const list = " Tester@Example.com, second@example.com ";
    expect(v4EmailAllowed("tester@example.com", list, "beta")).toBe(true);
    expect(v4EmailAllowed("other@example.com", list, "beta")).toBe(false);
    expect(v4EmailAllowed(null, list, "beta")).toBe(false);
  });
  it("requires explicit public mode and a nonempty identity", () => {
    expect(v4RolloutMode("true", "public")).toBe("public");
    expect(v4EmailAllowed("a@b.co", "", "public")).toBe(true);
    expect(v4EmailAllowed(null, "", "public")).toBe(false);
    expect(v4EmailAllowed("a@b.co", "a@b.co", "off")).toBe(false);
  });
});
