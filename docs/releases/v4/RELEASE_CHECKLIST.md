# Orire V4 release checklist

Baseline reviewed 2026-12-01: `cabbee5c6884ab76f71f54f22d90faf8b711f759`.
This is a release-readiness record, not approval to activate V4. Existing rollout instructions: [v4-release.md](../../v4-release.md). Do not change production flags as part of documentation work.

## Phase tracker

- [x] R1 Release preparation and scope freeze (engineering; transferred operational gates remain mandatory)
- [ ] R2 Architecture and code quality
- [ ] R3 Database migration, backup and recovery
- [ ] R4 Security, privacy and data protection
- [ ] R5 Functional QA and regression
- [ ] R6 Performance, scalability and AI cost
- [ ] R7 Staging validation
- [ ] R8 Operational readiness
- [ ] R9 Final readiness review
- [ ] R10 Controlled production rollout
- [ ] R11 Post-release stabilization
- [ ] R12 Public launch

## R1 evidence

- [x] Repository and main HEAD identified.
- [x] V4 candidate commit identified; V4 code and rollout documentation present.
- [x] Production aliases mapped to the same candidate commit through hosting metadata.
- [x] Open pull requests reviewed: none at baseline.
- [x] All 12 open issues classified in [release scope](RELEASE_SCOPE.md); acceptance and closure remain pending in assigned phases.
- [x] Initial feature inventory: workspace/home, library, studio, refine, simulate, interview, Copilot, CV versions/export, applications, progress, plan/billing. Acceptance tests outstanding.
- [ ] CI and branch protection audit: [baseline CI](https://github.com/darothub/orire/actions/runs/46208786939) passed lint, typecheck, unit tests, CI schema application, build, OCC authorization/versioned CV E2E and full Playwright regression. Detailed protection settings inaccessible; new run and security scans outstanding.
- [ ] Verify effective beta access (R5) and preview database isolation (R3); configuration presence alone is insufficient.
- [ ] Establish a tested rollback baseline and execute rollback drill (R7/R8).
- [x] Proposed branch strategy documented in [release scope](RELEASE_SCOPE.md): independent PRs to protected main; hosting deployment checks remain mandatory.
- [x] Checklist recorded and merged via PR #369.
- [ ] Owner approves final feature scope.

## Release gates

- Dependency audit triage: CI installation reported 27 advisories (4 critical, 11 high, 11 moderate, 1 low) in run 46706433687; verify affected packages, runtime reachability and remediation before public launch (R4/R2.15). No blanket forced upgrade.

- Confirm rollout and emergency disable semantics with regression tests.
- Review account identity, authorization, entitlement, request validation and data lifecycle.
- Verify dependency and secret scans, deployment preflight enforcement and environment parity.
- Verify migrations against a disposable representative database, backup and restore procedure.
- Reconcile pending AI evaluation and owner authorization with [OCC readiness](../../occ-m8-release-readiness.md); do not enable OCC without required evidence.
- Verify release version metadata and traceability.
- Record CI, staging and production smoke evidence; no customer data in test artifacts.
- Keep detailed security findings and sensitive operational information in an access-controlled register, not public repository documentation.

## Decision

NO-GO for expanding access or formal public launch until gates are met. Existing deployment is not evidence of public feature activation. No production configuration changes or database writes were performed during baseline review.

## R1.3 rollout containment

- [x] Map V4 pages and shared OCC route authorization.
- [x] Implement explicit rollout modes and canonical identity checks on independent branch.
- [x] Add unit and dedicated browser regression coverage and CI wiring.
- [x] Verify PR CI and full regression evidence: PR #370 merged; [successful PR CI](https://github.com/darothub/orire/actions/runs/46601229026).
- [x] R1.3 engineering complete; remaining operational gates transferred to R5 and R7 with owner agreement.

## R1.4 deployment hardening

- [x] Inspect deployment and managed configuration scripts.
- [x] Implement production build snapshot validation before migrations.
- [x] Add manifest and invalidate marker during production sync.
- [x] Detect stale release keys and validate explicit rollout settings.
- [x] Align CI Node major with hosting runtime (24).
- [x] Add synthetic configuration regression tests.
- [x] PR #371 merged; [PR CI](https://github.com/darothub/orire/actions/runs/46639903394) and [main CI](https://github.com/darothub/orire/actions/runs/46643833030) succeeded.
- [x] Production configuration bootstrap and stale release configuration remediation completed by owner; successful deployment build logged snapshot verification and domain assignment verified on 2026-12-01.
- [x] R1.4 engineering complete; remaining operational gates transferred to R3 and R8 with owner agreement.

## R1 milestone status

- [x] R1.1 repository baseline
- [x] R1.2 initial repository inspection (deeper audit in R2–R4)
- [x] R1.3 release containment engineering
- [x] R1.4 deployment hardening engineering
- [x] R1.5 release scope freeze: PR #372 merged; owner clarified V4-only direction and standalone OCC retirement. See [scope](RELEASE_SCOPE.md).

## Transferred mandatory operational gates (owner agreed)

- [ ] R3: Verify preview runtime database isolation, migration and recovery.
- [ ] R5: Verify effective production beta access for eligible/ineligible accounts and plan entitlement behaviour.
- [ ] R7: Execute authorized non-production emergency disable/rollback drill, including shared Classic compatibility.
- [ ] R8: Configure and verify required hosting deployment approval checks; enforce before public rollout.

These are deferred to named phases, not waived. Production configuration snapshot verification does not prove the actual beta cohort or public eligibility. Public rollout remains NO-GO until all mandatory gates pass.

## R2 architecture and code quality

- [x] R2.1 static dependency inventory — PR #373 merged to main.
- [x] R2.2 OCC domain architecture and versioning — ADR 0003 integrated via PR #375.
- [x] R2.3 strategic DDD and context mapping — ADR 0004 and context map merged via PR #375.
- [x] R2.4 Modular monolith foundation: PRs #376–#381 integrated; architecture checks, build and full Playwright passed in PR #381 run 46769796278. Runtime migration and security advisory triage remain subsequent work.
  - [x] R2.4.1 Billing usage public contract and server-only facade; PR #377 merged into main, CI run 46715519821 passed.
  - [x] R2.4.2 Host composition and dependency injection: PR #379 integrated #378 into main; CI 46764267153 passed.
  - [x] R2.4.3 Legacy dependency inventory and controlled exceptions: PR #380 merged; CI 46767994918 passed.
  - [x] R2.4.4 Checker hardening and final regression: PR #381 merged; CI 46769796278 passed.
- [x] R2.5 Standalone OCC retirement: final parity/persistence PRs #401 and #403 merged; documented residual reliability/UX gates retained.
  - [x] R2.5.1 Regression transition matrix and V4 coverage for retained resources, chat isolation and lifecycle, interview recovery, and mobile layout. Required CI tiers passed locally on 2026-12-02; PR #382 merged and CI 46778022624 passed. See the [transition matrix](OCC_REGRESSION_TRANSITION.md) for outstanding retirement gates and supplemental OCC3 results.
  - [x] R2.5.2 Strict V4 authorization consolidation: retained routes use canonical V4 guard, plan and AI controls preserved, direct rollout/entitlement regressions added; PR #383 merged; CI 46873008946 passed. Standalone UI retirement and historical access remain mandatory R2.5.3–R2.5.5 gates.
  - [x] R2.5.3 Standalone pages and launcher retirement: strict bookmark redirects, removed Classic launcher and alternate OCC4 shell, redirect/visual regression and historical API checks added. See [retirement disposition](OCC_UI_RETIREMENT.md). PR #384 merged; CI 46882709730 passed.
  - [x] R2.5.4 Legacy API cleanup and historical data access: canonical verified identity, account career data page/API, OCC export coverage, snapshot append protection and four obsolete endpoints removed. PR #385 merged; CI 47043779980 passed. See [historical data disposition](OCC_HISTORICAL_DATA.md).
  - [x] R2.5.5 Dead code and final regression: removed 15 retired UI files and standalone guard; serialized history operations, confirmed deletion and content-based autosave; added regression. See [final retirement review](OCC_FINAL_RETIREMENT.md). Batch 1 parity PR #401 merged (CI 49276236398 passed). Batch 2 PR #403 merged; branch CI 49324163611 and PR CI 49327163400 passed.
- [x] R2.6 Identity and access: PRs #394, #395 and #404 merged; remaining deployment/security operational gates retained.
  - [x] R2.6.1 Canonical identity foundation: PR #394 merged; strict verified actor contract and host adapter.
  - [x] R2.6.2 Shared Classic guards, status and billing identity reads; infrastructure facade and identity exception removal implemented. Merged in PR #395; full CI passed.
  - [x] R2.6.3 Atomic recovery, verification and magic token claims; transactional credential/verification writes and serialization retries implemented. Merged in PR #395; full CI passed.
  - [x] R2.6.4 Concurrent signup handling and real-account/token lifecycle regressions implemented. See [identity completion](IDENTITY_COMPLETION.md). Merged in PR #395; full CI passed.
  - [x] R2.6.5 Session revocation and account deletion authorization; additive migration and regression coverage.
  - [x] R2.6.6 Final architecture and security acceptance; #404 merged, branch CI 49402473657 passed.
- [x] R2.7 Billing and entitlements. PRs #396–#399 merged with full branch and PR CI.
  - [x] R2.7.1 Conditional meter/coach reservations, period-bound refunds and transactional webhook dedupe merged in PR #396; branch and PR CI passed. See [billing consistency](BILLING_CONSISTENCY.md).
  - [x] R2.7.2 Durable meter debit IDs, transactional refund dedupe, shared meter policy and reservation facade merged in PR #397; full branch and PR CI passed. See [durable reservations](BILLING_RESERVATIONS.md).
  - [x] R2.7.3 Entitlement/webhook persistence consolidation, zero adapter exceptions and bounded Classic download/coach-step admission merged in PR #398; full branch and PR CI passed. See [billing consolidation](BILLING_CONSOLIDATION.md).
  - [x] R2.7.4 Atomic refine success accounting and revision-checked current-state subscription reconciliation merged in PR #399. See [billing reconciliation](BILLING_RECONCILIATION.md). Provider execution/crash recovery remains R2.13–R2.14 orchestration/reliability scope.
- [ ] R2.8 CV document management.
  - [x] R2.8.1 Document facade, transactional library and fact updates, and V4 revision/undo safeguards. See [owned CV persistence](DOCUMENT_OWNERSHIP.md).
  - [ ] R2.8.2 Version-bound autosave: implementation and database regression pending final CI and merge.
  - [ ] R2.8.3 Stale proposal entry identity and import employment-period integrity: implemented, final hosted CI pending. Signed proposal provenance and full import/browser acceptance remain R2.9/R2.13 and R5.
  - [ ] R5 document conflict recovery and import-format journeys; validate local draft recovery and visual evidence.
- [ ] R2.9 OCC engine and versioned contracts.
- [ ] R2.10 Application tracking.
- [ ] R2.11 Templates and publishing.
- [ ] R2.12 Privacy and account lifecycle.
- [ ] R2.13 Cross-context orchestration and events.
- [ ] R2.14 Reliability, consistency and error handling.
- [ ] R2.15 Technical debt and architecture regression audit.

- [ ] R5 responsive mobile UX pass before public release: navigation, Copilot composer, CV preview, touch interactions and small-screen layouts; owner requested deferred from architecture work.
