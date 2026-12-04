# CI-04 — Playwright reliability

Baseline: main 1b37ae6b39b14d41423d0e76b13a6804be4c927f. CI remains GitHub-hosted, full suite, two parallel workers, one diagnostic retry and failure on flaky tests. No test exclusion or increased global timeout.

Code-review corrections:
- Shared fixture teardown always attempts scoped idempotent user cleanup, even if closing the context fails. Browser requests are closed first; no global database cleanup.
- Shell hydration uses the existing explicit cold-navigation budget, not the shorter ordinary assertion budget.
- Browser/layout and asynchronous persistence assertions poll the exact original conditions rather than sampling a single instant. Assertions about API response contracts remain immediate.
- Revision timestamp fixture uses a deterministic later timestamp, avoiding same-millisecond ambiguity.
- Database guard requires both explicit, identical loopback disposable URLs; regression tests reject absent, mismatched and remote values.

These are preventative findings, not proof that all historic failures share these causes. Known historical Prisma P2034 version conflicts were addressed in #387. No retries added.

Acceptance: full hosted feature-branch CI (all mandatory tiers, zero failures/flakes); then repeat targeted reliability cases in separate stress run if needed. Review logs and retain screenshots. Do not merge or open PR before exact head/base validation. No production behavior change. Broader historical failure telemetry and systematic stress testing remain open; avoid claiming flake elimination from a single passing run.
