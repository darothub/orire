# GitHub-first validation (supersedes local-first)

Decision: retire the mandatory local infrastructure experiment. Preserve feat/trusted-local-attestation as historical work, do not merge or activate it. No VM, signing keys, dedicated App or Docker required for PR submission.

## Developer workflow

Prerequisites: Git, Node/npm, authenticated GitHub CLI with repository branch push and PR permissions. Use feat/, fix/, refactor/, test/ or chore/ branches.

1. Fetch and integrate current main; implement and commit changes with regression tests.
2. Run npm run pr:ready. This pushes the exact clean candidate, waits for the latest full GitHub push CI, checks exact head/base and required stages, and only creates a PR on verified success.
3. On failure inspect the linked Actions run, fix and commit, then repeat. If main advances, integrate main and revalidate. If a failed run must be retried, rerun all jobs, not only failed jobs.
4. Review PR integration gate; GitHub ruleset requires up-to-date status and PR. Existing PRs are not duplicated.

Optional local commands: validate:fast, validate:build, validate:e2e, validate:pr. Local full validation needs Node 24, Docker, browser dependencies and free port 3100. No local report is authoritative; no advisory status is published by pr:ready. The optional hooks:install hook merely discourages direct main pushes. Existing installations automatically use the new hook after updating checkout.

## CI audit / decisions

- Existing CI runs static checks and E2E concurrently, caches npm/Chromium/Next data and builds once per E2E job. Keep full rollout/AI-off/Copilot/full suite, failure-on-flaky, screenshot artifacts, independent main CI.
- Docs-only and smoke selection are unreachable because ORIRE_FULL_FALLBACK is always true. Remove dead paths in a separately validated workflow change; keep full coverage.
- Existing authoritative branch-to-PR reuse accepted in PR #390: full branch 420s, reused PR 19s, 531s combined expensive runner time avoided. No local-to-hosted reuse.
- The required aggregate check is bound to GitHub Actions (ruleset 24872147); policy-changing candidates run full independent CI. App identity alone does not prevent a malicious candidate from modifying the workflow. Independently enforced policy review remains CI-07.
- Push and PR concurrency are per ref; avoid cancelling authoritative branch evidence when PR starts. Measure stages before sharding; retain separate disposable database per shard if adopted.
- Pre-PR command is a cooperative submission gate, not a prohibition on manual PR creation. GitHub still protects merges; head/base races are covered by strict required checks and fallback.
- No production changes. Next: reliability audit, stage measurements, actionable failure reporting, policy protection and controlled live acceptance.

## Historical evidence

#387: 894 non-browser tests, 262 browser executions passed, 74 skipped, zero failures/flakes. #388 introduced local evidence, #389 hosted reuse, #390 verified live reuse. Local infrastructure experiment is discontinued; no local execution savings claimed.

## CI-09 exact evidence reuse policy

Owner-approved change: allow identical-tree reuse for ordinary product code, append-only E2E regression additions (conservative diff check), schema updates and newly added migration SQL. Keep independent full PR validation for workflow/scripts/config/harness changes, existing migration edits, deletions and test modifications that remove lines or add obvious suppression/early-return/hook controls. The classifier is conservative and is not semantic proof of test strength; owner review remains required. Unrecognized or unreadable changes fall back to full CI. Full push CI, exact head/base/tree, latest successful attempt and complete required job evidence remain mandatory. Main validation is always independent. No ruleset change. This policy change itself must pass independent full PR CI; live acceptance on a subsequent eligible branch is required before declaring measured savings.
