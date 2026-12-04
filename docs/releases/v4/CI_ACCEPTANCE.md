# CI-08 — Controlled acceptance

Never merge intentional failure branches or deploy them to production. No PRs for known failing candidates. Actual hosted negative tests use synthetic fixtures, no real credentials.

| Scenario | Expected | Initial evidence |
| --- | --- | --- |
| Positive full branch | All jobs and required gate success | #391/#392 validated and merged |
| Eligible exact-tree hosted reuse | PR skips expensive jobs, gate passes | #390, run 47395390986 |
| Intentional lint failure | Checks and gate fail | test/ci-08-intentional-lint-failure, 650f025e6e5841c56641d0007ad094ce9cb2d59a; execution pending |
| Intentional browser assertion | E2E and gate fail | test/ci-08-intentional-browser-failure, a2043009f2afef6e027ba816dcc35a86f742974e; execution pending |
| Missing/stale evidence | No PR; independent full fallback | Existing unit tests; CI-05 stale target observed, live fallback pending |
| Candidate/main movement | No PR create | New submission contract tests |
| New failed attempt / duplicate PR | No PR create | New submission contract tests |
| Unauthorized merge/direct push | Remote ruleset prevents | Active ruleset verified; no destructive live attempt |
| Actual diagnostic output | Failure category and location | Requires refreshed CI-06 workflow on negative test branch after acceptance |

Main protection remains authoritative. Do not spoof statuses or intentionally attempt a direct main push. Independent review enforcement is pending eligible team reviewers. A cooperative CLI is not a security boundary, and a race between final remote read and PR creation cannot be eliminated by local logic. Strict GitHub checks protect the merge.

After negative runs complete, verify exact job outcomes and failing step logs, record run URLs and remove only disposable branches if authorized. Do not confuse expected negative results with product regressions. Full branch CI required for this acceptance-contract change.
