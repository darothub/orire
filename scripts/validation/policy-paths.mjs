// Changes to validation controls require independent full PR CI.
export const validationPolicyPaths = Object.freeze([
  ".github", ".githooks", "scripts", "e2e", "src/ci",
  "package.json", "package-lock.json", "playwright.config.ts",
  "vitest.config.ts", "eslint.config.mjs", "tsconfig.json",
  "next.config.ts", "prisma.config.ts", "prisma", "vercel.json",
  "AGENTS.md", "CONTRIBUTING.md", "SECURITY.md",
  "docs/releases/v4/legacy-exceptions.json",
]);
