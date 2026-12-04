import { test } from "node:test";
import assert from "node:assert/strict";
import { validationPolicyPaths } from "./policy-paths.mjs";
import { readFileSync } from "node:fs";
test("ownership, workflow, tests, scripts, dependencies and deployment controls invalidate reuse", () => {
  for (const p of [".github", ".githooks", "scripts", "e2e", "src/ci", "package.json", "package-lock.json", "playwright.config.ts", "vitest.config.ts", "eslint.config.mjs", "tsconfig.json", "next.config.ts", "prisma", "vercel.json", "AGENTS.md", "docs/releases/v4/legacy-exceptions.json"]) assert.ok(validationPolicyPaths.includes(p), p);
  assert.ok(readFileSync(new URL("./hosted-reuse-cli.mjs", import.meta.url), "utf8").includes("...validationPolicyPaths"));
});
