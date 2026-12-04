# Local-first validation

## Developer workflow

Prerequisites: Node.js 24, npm, Git, Docker running locally, GitHub CLI authenticated with permission to push branches, create PRs and publish advisory commit statuses. Port 3100 must be free. Browser dependencies must be installed on the host. Use a supported feature branch (feat/, fix/, refactor/, test/, chore/). Do not copy production credentials.

```sh
npm run hooks:install
git fetch origin main
git merge origin/main
# Commit the implementation and regression tests, then:
npm run validate:pr
npm run pr:ready
```

The second command reuses the latest complete report when commit, current main, tree and lockfile match; otherwise it runs the full validation again. The installed pre-push hook verifies the exact checked-out clean candidate and the latest report, not another ref or stale report. It blocks direct main pushes, multi-ref pushes and tag/delete operations; repository administration is outside this hook. Hosted CI still runs and is authoritative. The hook is a local safeguard, not a remote security boundary.

Validation uses a temporary committed worktree, npm ci, a disposable loopback PostgreSQL 16 Docker container, Prisma migrations, one production build and six Playwright tiers (off, beta, public, AI-off, Copilot, full). Partial fast/build/E2E runs cannot qualify as full PR evidence. Report files are ignored under .orire-validation/<commit>/<attempt>/; retain privately, including traces/screenshots. Review artifacts before sharing. No provider keys or local .env are intentionally passed to test subprocesses; worktrees are not security sandboxes for untrusted code.

## Trust boundary

orire/local-evidence is advisory and published using developer gh credentials. Digests detect mismatches between stored files, not malicious fabrication of an entire report. Never configure this status as a required trusted check. No conditional hosted skip is enabled. A separate restricted runner/reporter identity must verify exact head/base/tree, mandatory stages and browser outcomes using trusted policy, and publish a result that ordinary developers cannot forge. Do not install long-lived signing secrets into candidate-controlled test processes.

## Acceptance gates

- Foundation #387 merged; pre-PR run 47290026302: 894 non-browser tests, 262 passing browser executions, 74 skipped, zero failures/flaky. PR CI 47291155716 passed.
- Evidence reuse and hook: implementation plus regression tests; fresh branch CI and actual local execution required.
- Verify missing/stale/failed evidence, current-main changes, report alteration, unsupported refs, and reuse without a second local run on Node 24/Docker.
- Provision trusted identity, verify app-bound required checks and up-to-date target on main, test rejection of spoofed success, and test hosted fallback when evidence unavailable.
- Enable conditional reuse only after acceptance. Production release validation remains independent.

The active main ruleset previously contained only deletion and non-fast-forward restrictions. Repository owner/admin must configure required PR/status checks. No protection settings are changed by this code.
