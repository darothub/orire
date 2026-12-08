# R2.7.2 — Durable meter reservation accounting

Baseline: merged R2.7.1 (#396), `6a116fd3620904105cfdc74223753e29f71a5318`. R2.7 remains open pending the remaining billing migration.

## Behavior and boundary

A new MeterReservation records a server-generated debit ID, authenticated owner, metric, plan, original period and charged/refunded state. Reservation insert and conditional usage increment share one transaction. Quota denial rolls both back. Retrying the same ID with the same owner/metric/plan returns the original accounting result without another debit; a refunded ID cannot charge again. A replay is explicitly marked in the DTO and is not permission to repeat provider execution. IDs are host-only; no client charge/refund endpoint is introduced.

Refund requires the original owner and ID. An atomic charged-to-refunded transition and positive-count decrement of the original counter share one transaction. Concurrent callers and new service/client instances can refund only once. A failed decrement rolls the ledger transition back so recovery can retry. Missing/deleted/foreign reservations return false. Account deletion cascades both counters and ledger records.

Meter caps and UTC period selection now live in the browser-safe billing contract, with legacy plan/entitlement re-exports. Reservation persistence lives behind the billing server facade and dedicated host composition. Existing meter/coach reserveUsage callers use this service while retaining their callback API. The separate composition avoids coupling reservation persistence to the transitional usage-display adapter.

## Migration and acceptance

The additive migration creates MeterReservation and its ownership cascade/index; it does not rewrite existing counters or reconstruct old reservations. Apply the migration before running new code. Successful operations remain charged; there is no automatic timeout refund, which could credit successful work after a crash. Rolling code back leaves historical ledger rows intact; do not drop the table or rewind counters as part of a code rollback.

Regression coverage includes quota contention, parallel first-use retries of one ID, cross-client refund dedupe, wrong-owner rejection, refund failure rollback, UTC month rollover and account deletion. E2E persistence tests inspect the private infrastructure directly to exercise real PostgreSQL transactions outside Next; production imports use the public server facade/composition. This is an intentional test-only import outside src, not an application boundary exception.

Limitations: a host retry must retain the reservation ID in its execution context. Accounting idempotency does not implement provider-call idempotency or crash reconciliation. The compatibility callback does not expose its ID to a new HTTP request. Follow-up work remains for workflow-linked recovery, Classic refine/download migration, bounded coach follow-up steps, subscription ordering/unlinked-customer reconciliation, and removal of the two remaining R2.7 legacy adapter exceptions. No price, cap, UI, credentials, production configuration or live payment change. Full authoritative branch and independent PR CI remain required.
