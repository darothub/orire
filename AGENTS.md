<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Orire delivery quality gate

Before opening a PR, inspect existing tests, implement regression coverage, and validate the exact candidate including full Playwright and rollout tiers. Use `npm run pr:ready` locally; it reuses complete matching evidence. GitHub-only changes require a successful full feature-branch CI run for the exact head and current target before opening a PR. Do not claim local execution from source inspection, weaken tests to get green, or treat advisory local statuses as trusted. Keep existing hosted integration checks until the trusted evidence cutover is accepted. For UI changes retain screenshot evidence. See docs/releases/v4/LOCAL_FIRST_VALIDATION.md.
