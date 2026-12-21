# Studio–Copilot final acceptance — V4 release gate

Tracking: #459. Baseline: `b0bbc3262f18f0923d7665cf203b7d618518cf32` (merged #458).

## Verified baseline
- Main CI run [50856842925](https://github.com/darothub/orire/actions/runs/50856842925): completed successfully.
- Jobs: validation evidence resolution; lint/typecheck/unit; E2E Playwright; integration gate — all successful.
- These results establish existing CI health, **not** final cross-interface, factual, mobile or production acceptance.

## Acceptance matrix — evidence must be attached before signoff

| Gate | Procedure | Required evidence | Status |
| --- | --- | --- | --- |
| Studio/Copilot editing parity | On a seeded CV apply equivalent targeted edits from each entry point; compare complete persisted CV; undo and redo across refresh and cross-interface reopen; reject stale/concurrent changes | Test fixture, before/after equality assertions, persisted revision IDs, run link | Pending |
| Factual safety | Engineering, finance, healthcare and marketing CVs; test unsupported achievements, numbers, dates, credentials, negation, duplicates and ambiguous targets with representative live provider output | Sanitized inputs, expected/actual, human reviewer verdict and model/version | Pending |
| Desktop/mobile | Verify guided target selection, evidence gathering, grouped review/approval, preview, history and navigation on desktop and mobile, including overflow and accessibility | Actual browser screenshots and Playwright report | Pending |
| Production smoke | Non-destructive authentication, CV import without JD, optional JD attachment, Studio/Copilot access, preview/save/history, model fallback and error states | Environment/commit, smoke log, monitoring/rollback confirmation | Pending |

## Execution rules
1. Freeze feature work. Do not claim completion from mocked-provider tests or green CI alone.
2. Use synthetic CVs and dedicated test accounts; no changes to customer documents or real payments.
3. Record all defects with exact reproduction, severity and screenshots/logs. Open a narrowly scoped corrective PR only for confirmed defects or missing regression coverage.
4. Confirm release flags, migrations, observability and rollback separately in V4 production readiness.
5. Sign off **GO** only when all four gates pass and no release-blocking defects remain; otherwise **NO-GO** with blockers.

## Final decision
**PENDING — no release signoff yet.**
