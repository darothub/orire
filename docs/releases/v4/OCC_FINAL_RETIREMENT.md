# R2.5.5 final retirement review

Baseline #385 merged 6c0a800e9165e16160ffbb2ee6eced8cf6cdc29b, CI 47043779980 passed.

Removed 15 standalone component/style files, requireOccAccess, and obsolete beta policy and fixture helpers. Preserve OCC AI switch, integrated OCC4, historical APIs, models and evaluation fixtures. Source searches found no active external component consumers; build/typecheck and architecture gates must confirm. Old excluded browser specifications remain historical evidence, not passed coverage. Removed obsolete CI beta fixture variables only. Keep release-config managed key and coordinate central-config/Vercel cleanup separately; no production changes.

## Reliability
Serialize load/save/delete and prevent switching or composer submissions during history operations. Failed deletion retains local record and shows an error. Failed restoration blocks subsequent writes and allows retry via navigation/reload. Clear unsent composer on conversation change. Compare serialized actual transcript/context for autosave rather than lengths. Coverage recomputes when JD content changes. Existing serializable server update and snapshot protection retained.

## Disposition
- Retired standalone-specific UI: exact old composer layout, elapsed timer, Stop control, animation selectors and legacy agent picker. These are not claims of equivalent V4 features.
- Retained resource ownership, entitlement, snapshot consent, privacy export/deletion and version undo: active existing API regressions.
- Existing V4 chat reset, interview retry and mobile layout: active browser regressions.
- New delayed history load and failed delete/retry browser regression with screenshot attachment.
- Still open: explicit V4 multi-turn CV/JD isolation, invalid and late parse tests, grounded edit/approval and focus/reduced-motion parity, broader in-chat interview recovery. Do not mark all parity complete. R2.5.5/R5 acceptance needs direct evidence or explicit owner disposition.
- P1 remaining: cross-tab privacy deletion vs in-flight writes and stale cached conversations; local operation lock is not cross-device synchronization. Server update by missing backend ID denies rather than recreating but first save/idempotency and stale concurrent updates need R2.14 review. Unsaved navigation before debounce can defer persistence until return; no guarantee of flush on tab close. 
- P2: user data export pagination, richer privacy cards and CV metadata deletion disposition remain later gates. No schema or user-data removal.

Fresh CI and final review required. No claim of executed local tests or visual evidence before CI.

## Batch 1 and Batch 2 acceptance update

- Batch 1 merged in #401; exact integrated head 6ba3a910ebdf3889c5fef9e09dcdc601a79837fe, push CI 49276236398 passed. Added multi-turn isolation, invalid/late upload, grounded Review and selective/stale Refine, interview feedback retry, keyboard/focus and reduced-motion browser regressions. Exact retired standalone controls remain intentionally retired, not claimed equivalent. Feedback retry is session-scoped.
- Batch 2 implements expected conversation version on all existing-record saves; stale/missing versions conflict, deleted IDs do not recreate. Browser first saves retain an opaque UUID and the original pending payload until acknowledged; replays compare existing content, return the same record or conflict/deleted without recreating. Ambiguous local first-save deletion cancels the key transactionally. Existing unkeyed create callers remain compatible but are not idempotent. Receipts contain only random keys and record IDs, no transcript, CV/JD or content hashes; retained for the account lifetime to prevent resurrection and cascade on account deletion. New migration is additive and must be applied before code rollout.
- Browser-local deletion notification from Copilot (and the Career Data page, currently hidden for every plan; its API remains) hides the affected active history and clears cached state after in-flight work settles. Unsupported channels, offline devices and cross-device cache eviction are not guaranteed; server rejects writes after deletion. Navigation before debounce and tab-close flush are not guaranteed. Snapshot consent lifecycle and richer export/pagination remain R2.14/R5 follow-up; no broad production readiness claim.
- New API/browser tests cover stale writes, deleted record replay, cancelled first save, lost acknowledgement and cross-tab privacy deletion. Final Batch 2 CI, artifact review, owner disposition of deferred limitations and merge remain pending; do not mark R2.5 complete before acceptance.
