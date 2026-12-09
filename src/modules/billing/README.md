# Billing context

Browser-safe contracts and shared meter policy live in contracts/index.ts. The server facade exposes stateless factories; host composition supplies identity and infrastructure. Internal application and persistence files are private to the context.

Billing infrastructure owns entitlement queries/mutations, usage summaries, conditional quota admission, durable meter debit/refund transactions and atomic webhook processing. Legacy lib imports delegate asynchronously to the public facade through host composition. Usage display is not consumption authorization. Synthetic display compatibility remains isolated from authoritative plan policy.

R2.7.3 removes the remaining adapter exceptions and migrates Classic download admission. Workflow-linked refine recovery, durable coach follow-up refunds and subscription reconciliation remain outstanding. See BILLING_RESERVATIONS.md and BILLING_CONSOLIDATION.md for migration, rollback and acceptance limits.
