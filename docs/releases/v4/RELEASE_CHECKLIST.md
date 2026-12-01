# Orire V4 release checklist

Baseline reviewed 2026-12-01: `cabbee5c6884ab76f71f54f22d90faf8b711f759`.
This is a release-readiness record, not approval to activate V4. Existing rollout instructions: [v4-release.md](../../v4-release.md). Do not change production flags as part of documentation work.

## Phase tracker

- [ ] R1 Release preparation and scope freeze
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
- [ ] Open issues reconciled (initial inventory: #196, #236, #241, #248–#253, #259, #261, #291).
- [x] Initial feature inventory: workspace/home, library, studio, refine, simulate, interview, Copilot, CV versions/export, applications, progress, plan/billing. Acceptance tests outstanding.
- [ ] CI and branch protection audit: [baseline CI](https://github.com/darothub/orire/actions/runs/46208786939) passed lint, typecheck, unit tests, CI schema application, build, OCC authorization/versioned CV E2E and full Playwright regression. Detailed protection settings inaccessible; new run and security scans outstanding.
- [ ] Verify effective production flag values and environment isolation; configuration presence alone is insufficient.
- [ ] Establish a tested rollback baseline (hosting rollback candidates alone are insufficient).
- [ ] Decide release branch strategy with production deployment controls.
- [x] Checklist recorded and merged via PR #369.
- [ ] Owner approves final feature scope.

## Release gates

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
- [ ] Verify effective production configuration compatibility (still outstanding after PR #370 merge).
- [ ] Complete authorized non-production kill-switch drill.

## R1.4 deployment hardening

- [x] Inspect deployment and managed configuration scripts.
- [x] Implement production build snapshot validation before migrations.
- [x] Add manifest and invalidate marker during production sync.
- [x] Detect stale release keys and validate explicit rollout settings.
- [x] Align CI Node major with hosting runtime (24).
- [x] Add synthetic configuration regression tests.
- [ ] Verify PR CI and deployment gate in isolated environment.
- [ ] Owner verifies current production rollout and bootstraps manifest before merge.
- [ ] Configure and verify required hosting deployment checks.
- [ ] Verify preview runtime database isolation and migration recovery.
- [ ] Resolve stale release keys with owner approval; verify canonical config privately.
