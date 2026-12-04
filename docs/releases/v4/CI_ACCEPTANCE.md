# CI-08 — Controlled acceptance

Never merge intentional failure branches or deploy them to production. No PRs for known failing candidates. Actual hosted negative tests use synthetic fixtures, no real credentials.

| Scenario | Expected | Initial evidence |
| --- | --- | --- |
| Positive full branch | All jobs and required gate success | #391/#392 validated and merged |
| Eligible exact-tree hosted reuse | PR skips expensive jobs, gate passes | #390, run 47395390986 |
| Intentional lint failure | Checks and gate fail | test/ci-08-intentional-lint-failure, 650f025e6e5841c56641d0007ad094ce9cb2d59a; run 47435671821: lint no-restricted-imports failed, E2E success, gate failure |
| Intentional browser assertion | E2E and gate fail | test/ci-08-intentional-browser-failure, a2043009f2afef6e027ba816dcc35a86f742974e; run 47435698670: checks success, intended assertion failed both attempts, 199 other full tests passed, gate failure |
| Missing/stale evidence | No PR; independent full fallback | Existing unit tests; CI-05 stale target observed, live fallback pending |
| Candidate/main movement | No PR create | Six submission contract tests passed in hosted run 47435846856 |
| New failed attempt / duplicate PR | No PR create | Six submission contract tests passed in hosted run 47435846856 |
| Unauthorized merge/direct push | Remote ruleset prevents | Active ruleset verified; no destructive live attempt |
| Actual diagnostic output | Failure category and location | Requires refreshed CI-06 workflow on negative test branch after acceptance |

Main protection remains authoritative. Do not spoof statuses or intentionally attempt a direct main push. Independent review enforcement is pending eligible team reviewers. A cooperative CLI is not a security boundary, and a race between final remote read and PR creation cannot be eliminated by local logic. Strict GitHub checks protect the merge.

After negative runs complete, verify exact job outcomes and failing step logs, record run URLs and remove only disposable branches if authorized. Do not confuse expected negative results with product regressions. Full branch CI required for this acceptance-contract change.

## Recorded acceptance evidence (2026-12-04)

- https://github.com/darothub/orire/actions/runs/47435671821: verified exact lint rule and failing gate from job metadata/logs.
- https://github.com/darothub/orire/actions/runs/47435698670: verified expected assertion and retry failure, trace/video paths and failing gate. No PR created for either negative branch.
- https://github.com/darothub/orire/actions/runs/47435846856: six submission decision tests passed plus full hosted validation. Mocked CLI transport, not live CLI execution.
- CI-06 run 47435102541 and CI-07 run 47435303182 passed. CI-05 run 47427186004 passed on older target. Both CI-05 and CI-06 candidate branches refreshed to current main for exact ancestor validation.
- Still pending: live negative diagnostics on CI-06 policy; live stale-evidence fallback and concurrent cancellation; independent approval and actual unauthorized merge rejection are not exercised. No destructive main operation authorized or attempted.
