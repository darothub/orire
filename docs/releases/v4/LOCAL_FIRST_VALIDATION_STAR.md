# Local-first quality gate — STAR engineering report

## Situation
Orire V4's release preparation repeatedly exposed compilation, integration and browser regressions after pull requests were opened. PR #386's two failing checks shared TS2367: a redundant comparison prevented both typechecking and the production build. Local pre-push checks only linted changed files and ran related unit tests. The repository needed a stronger validation boundary without permanently duplicating full local and hosted execution.

## Task
Establish a local-first, commit-bound quality gate that preserves the existing architecture, unit and E2E coverage. Prevent PR creation for an unvalidated candidate, reuse a single production build for all browser tiers, and eventually accept trusted local evidence in GitHub with a hosted fallback. Preserve security and ownership invariants.

## Action
Introduced shared validation stages for local and GitHub execution, an isolated committed worktree with disposable PostgreSQL, mandatory Playwright rollout/AI-off/Copilot/full tiers, and SHA/base/tree-bound evidence with failure/flaky detection. Enabled pre-PR feature-branch CI as the transitional fallback. Kept hosted checks active pending trusted reporting and required-check setup.

Pre-PR run 47288891245 exposed three stale workflow-contract unit assertions and an intermittent serializable transaction conflict in CV version creation (HTTP 503 rather than 201). Updated the contract tests to assert both workflow invocation and underlying shared commands. Implemented bounded retries for Prisma P2034 on the entire transactional create/undo operation, preserving ownership, stale-version checks and serializable isolation. Added four deterministic unit tests covering retry policy.

## Result (verified so far)
Pre-PR validation executed without opening a PR. The initial candidate produced 859 passing and 3 failing unit tests, and 27 passing browser tests plus one flaky test in the Copilot tier. The quality gate rejected the candidate rather than accepting a successful browser retry. This demonstrates earlier detection of both workflow incompatibility and intermittent database failure. Corrective commits are present; fresh successful execution is not yet established. No measured time or cost saving is claimed. No local run, trusted reporter provisioning, duplicate-execution cutover or mandatory status-check ruleset has yet been verified.

Evidence: https://github.com/darothub/orire/actions/runs/47288891245

## Next acceptance gates
Fresh green branch CI, isolated local execution with Node 24 and Docker, actual evidence publication and trusted reporter provisioning, exact candidate/base verification, required merge checks and fallback tests. Do not accept developer-provided status alone as proof of trusted execution.
