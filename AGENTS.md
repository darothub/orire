<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Orire delivery quality gate

GitHub-first: use npm run pr:ready to push the exact committed candidate and wait for authoritative full feature-branch CI before opening a PR. Connector-only changes follow the same gate manually. Verify the current target, exact candidate and all required jobs/stages. No mandatory local infrastructure; local validation is optional and never authoritative. Do not weaken tests or hide flakes. Retain UI screenshot evidence, mandatory PR integration gate and independent main validation. See docs/releases/v4/LOCAL_FIRST_VALIDATION.md.

Follow CONTRIBUTING.md and the PR template. Explicitly identify validation-policy changes; never bypass the required integration gate. Ownership and review policy changes require owner authorization. See docs/releases/v4/CI_TEAM_GOVERNANCE.md.
