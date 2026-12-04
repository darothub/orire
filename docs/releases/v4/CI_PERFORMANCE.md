# CI-05 — Hosted performance experiment

Baseline: successful CI-04 push run 47409977426, exact head a4b6623fd4ed56f3d4cf50362393e5fd453d0fc9. E2E log timestamps (seconds): npm ci 71.7, production build 9.9, rollout 17.6, AI-off 5.4, Copilot 13.3, full regression 263.1. Full suite 199 passed/67 skipped; all tiers 262 passed/74 skipped, no failures/flakes. Caches hit. Checks run in parallel.

Experiment:
- Full regression only: 3 workers instead of 2. Rollout, AI-off, Copilot and optional local validation keep 2. No sharding, extra runner or changed test selection. Measure wall-clock, runner job duration, counts, flakes and resource errors before adoption. If slower or flaky revert worker increase.
- npm ci --prefer-offline in both jobs: preserve lockfile validation, lifecycle scripts, audit and network fallback. Never reuse an unverified node_modules tree. Savings unmeasured.
- Remove unreachable smoke/docs-only branches; full suite unconditional whenever reuse unavailable. Preserve all existing evidence step names, required aggregate gate and artifacts.
- Disable persisted checkout credentials in jobs running application code.
- Target under 300 seconds full validation; not a guarantee. Do not trade reliability for speed.
- Separate release blocker: baseline npm audit reported 27 vulnerabilities (11 moderate, 12 high, 4 critical); triage actual affected dependencies before production release. Do not blindly use npm audit fix --force.

Acceptance: compare equivalent full branch runs with warm caches and current main, record all tier counts, zero failures/flakes, overall elapsed and total job time. Repeat for stability before declaring sustained improvement. GitHub-hosted evidence reuse remains unchanged. No production changes.
