# Contributing to Orire

## Setup and delivery

Git, Node.js 24, npm and authenticated GitHub CLI are sufficient for submission. Local development may need extra services; no VM, Docker or local browser installation is mandatory for PR submission. Never use production credentials in tests.

1. Start a scoped feat/, fix/, refactor/, test/ or chore/ branch from current main.
2. Implement one coherent change; add regression tests. For UI changes obtain approval of the proposed design against actual Orire screenshots and retain desktop/mobile evidence.
3. Commit changes. Integrate current main without force-pushing shared branches. Run npm run pr:ready.
4. If hosted validation fails, inspect the run, fix the cause and push again. Never disable tests, relax assertions merely to pass, or hide flakes.
5. Supply the PR template details, including exact branch run, head and base, test evidence, risk, rollback and issue closure criteria. Only the owner or designated reviewer merges after the required integration gate is green. Do not enable auto-merge by default.

Local validation commands are optional: validate:fast, validate:build, validate:e2e, validate:pr. Full local testing needs disposable local services; reports are not trusted merge evidence.

## Ownership and policy changes

CODEOWNERS routes review to the initial repository steward. This is a routing mechanism, not enforcement while required owner approval is disabled. Do not assign unverified identities or teams. Changes to workflows, test infrastructure, dependency locks, architecture constraints, security settings and ownership require explicit review. Validation policy changes always require full independent hosted checks. Review test coverage, credentials, permissions and failure behavior, not merely green status.

Before granting write access to a second engineer, complete the team-mode checklist in docs/releases/v4/CI_TEAM_GOVERNANCE.md. A PR author cannot approve their own work. Never activate a mandatory independent review rule until eligible independent reviewers exist and have accepted responsibilities.

Report suspected vulnerabilities privately; see SECURITY.md.
