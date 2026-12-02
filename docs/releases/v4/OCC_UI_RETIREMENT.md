# R2.5.3 — Standalone OCC UI retirement

Prerequisite: PR #383 merged at 476f94bb1785a3369496dcb08489d12ff1ec467c; CI 46873008946 passed.

The three old URLs /occ, /occ/preview and /occ/v4 are now temporary server redirects to /app/copilot, only after requireV4Access. Ineligible callers receive not-found. The destination independently enforces V4 access. No legacy allowlist grants access. The general Classic workspace remains intact, but both links in the old Career-gated launcher are removed. The OCC4 component now renders only its integrated V4 frame; existing integrated behavior is retained.

## Test disposition

All 26 standalone specs listed in OCC_REGRESSION_TRANSITION.md are retained as source evidence but excluded from Playwright discovery by an explicit filename pattern. They exercised retired page DOMs and cannot run unchanged against redirects. The previous focused standalone CI tier is replaced by the rollout matrix with retirement tests and continued V4 resource, authorization, Copilot and legacy API tests. Do not interpret retirement as passing the old tests or proving parity. Existing retained V4 resource ownership, version undo, snapshot consent, plan metering and rollout checks remain active. Historical legacy profile/run authorization checks are preserved separately until R2.5.4.

The new retirement tests check anonymous, unverified, stale, eligible beta, and nonallowlisted accounts across all three modes, Classic workspace usability and absence of launcher links, integrated destination and desktop/mobile screenshots. CI artifacts are the visual evidence; no screenshot claimed before execution.

## Remaining gates

- P1: historical profile, advice, and structured snapshot access/consent and retention remain unresolved; do not delete API/data or claim privacy parity. R2.5.4 must provide an appropriate owner access/deletion path independent of subscription where required.
- P1: investigate snapshot replacement deletion before allowing historical chats to be overwritten.
- P2: retired UI behavioural equivalents still outstanding: multi-turn CV/JD context, upload/parse isolation, grounded review/approval, keyboard/focus/reduced motion and recovery. See detailed R2.5.1 matrix; R2.5.5 must explicitly resolve or accept each gap before public launch. The 18 supplemental pre-existing OCC3 failures are historical evidence, not fixes.
- P2: unused OCC2/OCC3 code and CSS remain intentionally until R2.5.5. No standalone route imports them. Verify actual consumers before deleting.
- No production flag or schema change. Confirm active legacy cohort transition before deployment; historical records are preserved in storage but not all have replacement UI access yet.

Fresh CI and merge required for milestone acceptance.
