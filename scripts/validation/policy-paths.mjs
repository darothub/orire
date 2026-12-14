// Validation machinery and trust controls always require independent PR CI.
// Product tests/schema/migrations are handled separately, not blanket-excluded.
export const validationPolicyPaths = Object.freeze([
  ".github", ".githooks", "scripts", "src/ci",
  "package.json", "package-lock.json", "playwright.config.ts",
  "vitest.config.ts", "eslint.config.mjs", "tsconfig.json",
  "next.config.ts", "prisma.config.ts", "prisma/migrations/migration_lock.toml",
  "vercel.json", "AGENTS.md", "CONTRIBUTING.md", "SECURITY.md",
  "docs/releases/v4/legacy-exceptions.json",
]);

const spec = /^e2e\/[a-zA-Z0-9_-]+\.spec\.ts$/;
const migration = /^prisma\/migrations\/\d{14}_[a-zA-Z0-9_-]+\/migration\.sql$/;
// The ordinary changes we allow are additions to tests, not edits/removals of
// existing lines. This is deliberately conservative, not semantic proof.
const riskyTestAddition = /\b(?:skip|fixme|only|todo|fail|setTimeout|slow|setRetries|setDefaultTimeout|setDefaultNavigationTimeout|configure|unroute|unrouteAll|mock|doMock|stubGlobal|spyOn|useFakeTimers|setSystemTime|beforeAll|afterAll|beforeEach|afterEach)\s*\(|\b(?:test|it|describe)\s*\[|\b(?:return|throw|continue|break)\b|\b(?:process\.env|eval\s*\(|Function\s*\()|\/\*|\*\/|^\s*\/\//;
export function canReuseAddedSpecLines(patch) {
  if (typeof patch !== "string" || !patch.trim()) return false;
  const added = [];
  for (const line of patch.split("\n")) {
    if (line.startsWith("--- ") || line.startsWith("+++ ") || line.startsWith("@@ ") || line.startsWith("diff --git ") || line.startsWith("index ") || line.startsWith("new file mode ") || line === "" || line === "\\ No newline at end of file") continue;
    if (line.startsWith("-")) return false;
    if (!line.startsWith("+")) return false;
    added.push(line.slice(1));
  }
  // An added test block may contain local route mocks and assertions; changes
  // to hooks, skip controls and early returns require independent review.
  return added.length > 0 && !added.some(line => riskyTestAddition.test(line));
}

export function policyChangeRequiresFullCI(changes, patchFor) {
  if (!Array.isArray(changes)) return true;
  for (const change of changes) {
    const { status, path } = change;
    if (typeof path !== "string" || !/^[AM]$/.test(status) && status !== "D") return true;
    if (validationPolicyPaths.some(p => path === p || path.startsWith(p + "/"))) return true;
    if (path.startsWith("e2e/")) {
      if (!spec.test(path) || status === "D" || !canReuseAddedSpecLines(patchFor(path))) return true;
    }
    if (path.startsWith("prisma/")) {
      if (path === "prisma/schema.prisma" && status === "M") continue;
      if (migration.test(path) && status === "A") continue;
      return true;
    }
  }
  return false;
}
