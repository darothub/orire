import { describe, expect, it } from "vitest";
import { returnPath, screenLabel } from "./returnPath";

describe("return path", () => {
  it("keeps workspace screens, with their query", () => {
    for (const path of ["/app", "/app/studio", "/app/studio/simulate?edit=job-description", "/app/copilot"]) expect(returnPath(path)).toBe(path);
  });
  it("rejects outside addresses, look-alikes and the plan pages", () => {
    for (const path of [null, "", "/", "/pricing", "//evil.test/app", "https://evil.test/app", "/app//evil.test", "/apple", "/app\\evil", "/app/plan", "/app/plan/compare", "/app/plan?billing=success", "javascript:alert(1)"])
      expect(returnPath(path)).toBeNull();
  });
  it("names the screen", () => {
    expect(screenLabel("/app/studio")).toBe("CV Studio · Edit");
    expect(screenLabel("/app/studio/refine")).toBe("CV Studio · Refine");
    expect(screenLabel("/app/cover-letter")).toBe("Cover Letter");
  });
});
