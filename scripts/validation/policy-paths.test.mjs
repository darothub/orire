import { test } from "node:test";
import assert from "node:assert/strict";
import { validationPolicyPaths, canReuseAddedSpecLines, policyChangeRequiresFullCI } from "./policy-paths.mjs";
import { readFileSync } from "node:fs";
const added = 'diff --git a/e2e/a.spec.ts b/e2e/a.spec.ts\n--- a/e2e/a.spec.ts\n+++ b/e2e/a.spec.ts\n@@ -1,0 +2,3 @@\n+test("regression", async ({ page }) => {\n+  await expect(page.getByText("hello")).toBeVisible();\n+});\n';
const classify = (status, path, patch = added) => policyChangeRequiresFullCI([{ status, path }], () => patch);
test("trust controls and harness changes invalidate reuse", () => {
  for (const p of [".github", ".githooks", "scripts", "src/ci", "package.json", "package-lock.json", "playwright.config.ts", "vitest.config.ts", "eslint.config.mjs", "tsconfig.json", "next.config.ts", "prisma.config.ts", "vercel.json", "AGENTS.md", "docs/releases/v4/legacy-exceptions.json"]) {
    assert.ok(validationPolicyPaths.includes(p), p);
    assert.equal(classify("M", p), true, p);
  }
  for (const p of ["e2e/database.ts", "e2e/fixtures.ts", "e2e/session.ts", "prisma/migrations/migration_lock.toml"]) assert.equal(classify("M", p), true, p);
  assert.ok(readFileSync(new URL("./hosted-reuse-cli.mjs", import.meta.url), "utf8").includes("policyChangeRequiresFullCI"));
});
test("ordinary product changes, additive regression tests and new migrations can reuse exact evidence", () => {
  assert.equal(classify("M", "src/components/occ4/Occ4Workspace.tsx"), false);
  assert.equal(classify("M", "e2e/a.spec.ts"), false);
  assert.equal(classify("A", "e2e/a.spec.ts"), false);
  assert.equal(classify("M", "prisma/schema.prisma"), false);
  assert.equal(classify("A", "prisma/migrations/20261214150000_new_table/migration.sql"), false);
});
test("test deletion, replacement, suppression, hooks, ambiguous patch and old migration changes fail closed", () => {
  assert.equal(classify("D", "e2e/a.spec.ts"), true);
  for (const patch of ["", added + '-expect(actual).toBe(expected);\n', added + "+test.skip(true);\n", added + "+test.only('focus', () => {});\n", added + "+test.beforeEach(() => {});\n", added + "+return;\n", added + "+/*\n", added + "+// test disabled\n", added + "+test.describe.configure({ retries: 4 });\n"]) assert.equal(canReuseAddedSpecLines(patch), false, patch);
  assert.equal(classify("M", "prisma/migrations/20261214150000_new_table/migration.sql"), true);
  assert.equal(classify("D", "prisma/schema.prisma"), true);
  assert.equal(classify("R100", "e2e/a.spec.ts"), true);
  assert.equal(policyChangeRequiresFullCI(null, () => added), true);
});
