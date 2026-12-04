# CI reuse acceptance

This documentation-only candidate exercises the authoritative branch-to-PR validation reuse introduced in #389. No application, dependency, test or workflow configuration changes are included.

Acceptance: the exact candidate must pass full branch validation against current main before a PR is opened. The PR must then show successful evidence resolution, skipped redundant checks and E2E jobs, and a successful GitHub Actions Integration gate. Missing or stale evidence must trigger independent full validation. Actual run IDs, timing and outcomes will be recorded separately after verification; this file does not claim acceptance has already succeeded.

Local developer reports remain advisory. Trusted local-to-GitHub result reuse is a separate acceptance gate.

## Verified acceptance — 2026-12-04

PR #390 merged. Candidate 87094b9d3705ca2a34f5844d3c05a32edbfb854d; target e782994ea1cbd3bc58a581a174c08a3b5ee376d8.

- Full branch CI [47376655172](https://github.com/darothub/orire/actions/runs/47376655172): all four jobs successful, 420 seconds elapsed (16:30:12–16:37:12 UTC). Lint/types/unit 140 seconds; build/E2E 391 seconds; resolver 10 seconds; gate 3 seconds.
- PR CI [47395390986](https://github.com/darothub/orire/actions/runs/47395390986): resolver and mandatory gate passed, both expensive jobs skipped, 19 seconds elapsed (18:13:24–18:13:43 UTC). Resolver 10 seconds; gate 2 seconds.
- Observed reduction versus the same candidate's full branch pipeline: 401 seconds (95.5%), 22.1x faster; 531 seconds of combined expensive job runtime avoided. Not a measured billing saving or production deployment saving.
- Ruleset 24872147 active, PR required, strict up-to-date status policy, required Integration gate bound to GitHub Actions integration 15368, no bypass actors.

Independent full fallback was verified before #389 merge; live stale/missing-evidence activation test remains pending. Local-to-GitHub reuse remains untrusted and disabled; actual developer-machine execution and isolated trusted reporter provisioning remain outstanding. The required status check source alone does not protect against candidate changes to workflow definitions; protect validation policy through independent review/required workflows before treating this as an adversarial trust boundary.
