# R2.7.4 — Atomic refine accounting and subscription reconciliation

Baseline: merged R2.7.3 (#398), `4349cf609a2f94a679ce68e94995466d5f2e1c6e`. R2.7 implementation acceptance remains pending full branch/PR CI and merge of this slice.

## Refine accounting

The first successful provider result claims ConsumedRefineRun and conditionally debits the shared refine counter in one transaction. Compare/fallback successes for the same signed run cannot charge again. Fully failed provider attempts never call the accounting service. A failed counter write rolls back its claim so retry can succeed. Distinct successful runs cannot debit beyond the existing cap. Ownership is checked when replaying an existing claim.

The route no longer silently swallows accounting failures. Exhaustion returns the existing error envelope with a 402 code; storage failure returns a sanitized retryable 503 code. A result is not returned as successful without confirmed accounting. Unlimited and synthetic/anonymous compatibility paths retain their existing behavior. The existing success-only policy means provider work occurs before the final debit; this does not reserve provider capacity before execution or cache provider results across requests.

Historical consumed-run rows are preserved, including potentially orphaned markers from older best-effort code. No retroactive charges, counter reconstruction or data rewrite are attempted.

## Subscription reconciliation

Signed subscription and subscription-checkout events identify the customer, then reconcile from a complete current Stripe subscription listing. Event status/price payloads are not applied directly, so an old update cannot restore a canceled plan and an old deletion cannot clear a replacement active subscription. Raw-body signature validation still precedes reads or writes.

A new Entitlement.billingRevision coordinates concurrent observations. Each reconciliation reads the stored owner/revision, fetches current provider state outside any database transaction, then atomically claims the webhook event and updates that same owner/customer/revision. A conflict rolls back the event claim and refetches state; at most four observations are attempted before returning a retryable failure. Existing module entitlement writers increment the revision too. Committed duplicate events skip provider reads.

Unlinked customers are not acknowledged as handled: the route returns failure and retains no claim, allowing delivery to succeed after linkage completes. Provider failures, incomplete listings, foreign customer results, unmapped active prices and multiple active subscriptions also leave the event retryable. Pagination is bounded at ten 100-item pages; ambiguous accounts require billing/configuration review. Only one active/trialing mapped subscription grants paid access; other statuses retain the existing free-access policy. No Stripe mutations, payment operations or price changes are introduced.

## Acceptance and limits

R2.7 now has a central meter policy, module-owned entitlement and reservation persistence, durable meter refund dedupe, atomic webhook/refine accounting, bounded concurrent meter/download/coach-step admission and failure/refund regressions. The exception register remains empty. Full candidate and independent integration CI must pass before merge/closure.

Tests cover fully failed calls, successful fallback with one accounting call, sanitized storage errors, concurrent successes and quota exhaustion, refine rollback/retry, unlinked delivery retry, duplicate events, stale in-flight observations, bounded conflict retries, pagination and old deletion versus a replacement subscription. PostgreSQL tests use injected provider snapshots; live Stripe behavior/configuration is not claimed as tested.

Provider execution exactly-once behavior, cached result recovery, request replay across uncertain network outcomes, cross-process coach-step execution/refund identity and broader crash reconciliation remain cross-context orchestration/reliability work (R2.13–R2.14). Billing accounting idempotency alone does not prove those runtime guarantees. This is not an automatic background reconciler; it relies on webhook delivery/retry. Older deployment workers do not participate in the new revision protocol.

The additive migration adds a revision column with default zero and must precede new code. It does not change existing plans/counters. Rollback is a compatible code revert while preserving the column, counters and ledgers. No UI layout, production settings, credentials or live payment change.

## Final architecture disposition

R2.7.1–4 are merged (#396–#399), with the release checklist recording full branch and PR CI. No additional billing persistence refactor is needed for this batch. Live payment-provider configuration and paid/free entitlement journeys remain mandatory R5/R7 acceptance; crash recovery and execution idempotency remain R2.13–14. No live payment operations performed.
