import { describe, expect, it } from "vitest";
import { occFeatureEnabled } from "./access";

describe("OCC independent AI switch", () => {
  it("recognizes only explicit true", () => {
    for (const value of ["", "false", "1", "TRUE"]) expect(occFeatureEnabled(value)).toBe(false);
    expect(occFeatureEnabled("true")).toBe(true);
  });
});
