import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

describe("coach trial command", () => {
  it("can resolve the app's TypeScript aliases and print usage without a provider key", () => {
    const output = execFileSync(process.execPath, ["--import", "tsx", "scripts/coach-trial.ts", "--help"], {
      cwd: process.cwd(),
      encoding: "utf8",
      env: { ...process.env, OPENAI_API_KEY: "", ANTHROPIC_API_KEY: "" },
      timeout: 10_000,
    });
    expect(output).toContain("Usage: npm run coach:trial");
    expect(output).toContain("--answers");
    expect(output).not.toContain("total model calls:");
  });
});
