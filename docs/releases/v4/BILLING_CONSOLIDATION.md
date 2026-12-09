# R2.7.3 — Billing persistence ownership and bounded admission

Baseline: merged R2.7.2 (#397), `f87079cf9ecae10f15ae808b4f744b7996eef478`.

Entitlement reads/writes, quota persistence, usage summaries and atomic webhook processing now live in the billing module infrastructure. The public server facade composes a stateless persistence API. Legacy lib/entitlement and webhook imports are typed async compatibility delegates to host composition; they retain argument/result and transaction-client behavior, without duplicating persistence logic. Public summary/subscription DTOs are browser-safe billing contracts.

The usage-display adapter now supplies only request-derived identity and delegates usage calculation to the module. Synthetic UUID-scoped display compatibility stays isolated inside billing infrastructure and retains its previous output. Both remaining R2.7 adapter exceptions are removed; the exception register is empty. Pricing/provider Stripe SDK setup, legacy UI plan descriptions and other host workflows are not claimed to be fully migrated.

Classic download admission now uses the same durable conditional reservation as metered AI calls. Concurrent Free download authorizations can admit only three; paid unlimited download behavior and the existing response shape/copy remain. Downloads still debit before client-side file creation, as before; the server cannot establish whether the browser ultimately saved a file. Coach follow-up admission uses conditional increments without temporary overspend. If coach-token signing fails after analyze admission, the original reservation is refunded before propagating the error.

Regression coverage includes parallel Classic download admission, parallel coach step admission, token-signing failure refund, existing real PostgreSQL reservation/refund and webhook rollback tests, and the full browser tiers through the compatibility entry points. Static dependency checks must confirm no new cross-domain/cyclic debt. Changes to the exception register and E2E tests are validation-policy changes requiring explicit review and full independent PR CI.

R2.7 remains open. Refine still retains its historical best-effort success accounting and separate consumed-run ledger; reliable workflow-linked recovery needs a separate design preserving multi-provider one-charge and all-failed zero-charge behavior. Coach follow-up refund dedupe remains request-local. Subscription ordering, unlinked-customer recovery and workflow reconciliation remain mandatory follow-ups. This slice does not claim those gaps are closed.

No schema, prices, plan caps, UI, production settings, credentials or live payment changes. Rollback: compatible code revert; preserve the additive R2.7.2 reservation table and existing counter data.
