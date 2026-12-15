# R2.8.1 — Owned CV persistence and revision transactions

The Documents server facade owns the working CV, library document operations, the fact ledger and the existing V4 revision approval and undo flow. Server actions supply the session actor, and every document lookup and mutation is scoped to that actor. Classic read and verified write gates and the V4 rollout gate remain at the existing entry points.

Working CV saves and library create, activate and delete operations commit their pointer changes with the related document work. Concurrent first saves converge on one working document. Autosave preserves a library title unless an explicit title is supplied. Legacy accounts still fall back to their newest owned CV when the pointer is absent or invalid. Concurrent fact edits merge against current stored state inside a serializable transaction, preserving newer deletion tombstones.

V4 revision approval validates the source owner, timestamp and original passage before any writes, then creates a private version and provenance together. A rejected change leaves the source and working pointer untouched. Undo protects an edited version and the effective active version, including legacy fallback, and deletes the version and provenance together. Existing version IDs and data remain compatible. No migration is needed. Rollback is a code revert.

The PostgreSQL suite covers concurrent first saves, delete-versus-activate, ownership rejection and merged facts. V4 HTTP regressions cover rejected approval without pointer changes and undo protection for a fallback-selected revision, alongside existing ownership, stale-source and successful-undo tests. Full branch and PR validation are required before acceptance.

Remaining R2.8 work covers version-bound Classic autosave conflicts across tabs, proposal provenance beyond the current source and passage checks, and import acceptance. Existing share/export operations and refine history remain on their current host paths. Historical saves still select the effective active document at write time, so this slice does not claim stale client draft detection.

## R2.8.2 — Version-bound working autosave

Browser autosave carries the editor's exact owned document ID and last acknowledged timestamp (or explicitly empty cloud). Serializable writes reject stale versions, switched/deleted targets and competing first saves. The browser serializes saves and does not retry conflicts against a different target; local draft remains available in the current editor. Library activation binds the loaded snapshot. Unknown cloud state fails closed. No migration needed. Dedicated browser UI conflict recovery, proposal provenance and import acceptance remain pending; this is not full R2.8 closure.

## R2.8.3–4 — Partial provenance and import acceptance

Stale positional proposals now require matching entry identity and employment/project metadata before offering a rewrite. Multi-source import preserves conflicting known employment periods and does not merge an undated entry into an ambiguous match. Regression tests added. This is client-side proposal integrity, not a server-issued signed AI proposal receipt. Full import-format/browser acceptance and explicit conflict recovery remain R5 gates; durable proposal/execution provenance remains R2.9/R2.13. No claim of full factual verification of imported content.
