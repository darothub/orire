# R2.7.1 — Billing concurrency and recovery

Builds on merged R2.6 completion (#395). This slice repairs concrete quota/refund and webhook consistency gaps before the broader billing module migration. R2.7 remains open.

Meter and coach stores now reserve using a conditional database increment against the existing PLAN_METERS cap. Concurrent requests cannot admit above the cap or temporarily debit denied requests. Coach analysis uses the shared meter gate instead of a read-then-consume check. Each reservation captures its storage period; a failure after UTC month rollover refunds the original month. Undo callbacks share one refund across repeated/concurrent calls and permit retry after storage rejection. Legacy refunds use an atomic positive-count predicate so concurrent decrements cannot cross zero.

Webhook event claims and entitlement mutations commit in the same PostgreSQL transaction. Failed handlers roll both back; duplicate deliveries wait for the winner and skip only a committed claim. Signature validation still precedes processing over the raw body. External Stripe subscription reads occur before opening the database transaction. Inactive checkout subscriptions cannot grant a paid plan. No live payment calls are made by regressions.

Coverage includes real PostgreSQL parallel quota/coach reservations, refund floor and repeated undo, webhook failure after mutation followed by concurrent retry, plus unit tests for month rollover, refund retry, signature ordering and transaction propagation. Full hosted branch and PR integration gates are mandatory before acceptance.

Limits and next slice: undo callbacks are request-local, not durable reservation IDs or cross-process refund dedupe. Existing Classic refine/download accounting, subscription event ordering and unlinked-customer handling require further migration. Consolidating billing infrastructure behind the module facade and removing the remaining two R2.7 exceptions are follow-up work; this PR does not claim full R2.7 acceptance. No prices, plan caps, schema, UI or production settings change. Rollback is a compatible code revert.
