# CI reuse acceptance

This documentation-only candidate exercises the authoritative branch-to-PR validation reuse introduced in #389. No application, dependency, test or workflow configuration changes are included.

Acceptance: the exact candidate must pass full branch validation against current main before a PR is opened. The PR must then show successful evidence resolution, skipped redundant checks and E2E jobs, and a successful GitHub Actions Integration gate. Missing or stale evidence must trigger independent full validation. Actual run IDs, timing and outcomes will be recorded separately after verification; this file does not claim acceptance has already succeeded.

Local developer reports remain advisory. Trusted local-to-GitHub result reuse is a separate acceptance gate.
