# Standalone Copilot — Batch 6: concurrency, security, persistence and billing

Tracking: #437 (earlier partial merge #438 closed it). This follow-up integrates the previously unmerged full hardening candidate after Batch 7 (#439). Baseline: current main; preserve the already delivered transcript window, interrupted append recovery and agent-context acceptance. The existing Studio/Copilot designs, entitlement rules, database schema and rollout flags are unchanged.

## Invariants

- The authenticated V4 layout renders account-sensitive surfaces only after the storage scope is ready for that actor. A rebind disables the scope while sensitive stores are being hydrated.
- The mounted Copilot captures its actor. Account-bound history requests (including uncertain creation/append retries), private review, simulations, chat, interview, version lookup, refinement and CV upload reject a mismatched actor before accessing resources or calling AI. The binding is not authentication; legacy clients without a binding still pass their existing canonical authorization and ownership checks. Existing conversation create/append idempotency, version checks, retention policy and deletion tombstones remain authoritative.
- Studio review and shared simulation/retone/refine and interview requests bind their current account; Interview has an exclusive same-tab run slot for questions and feedback and keeps the original role/CV context for the Studio practice session. No unrelated result is shared across surfaces.
- Usage mirrors are account-bound and latest-request-wins. A stale actor does not select a usage record and cannot populate another account's mirror. Interview question and full simulation refresh their display usage on completion. Server gates remain authoritative.
- Metered simulation uses the existing atomic reservation ledger and returns the original error contract when capped. A failed provider call refunds its own reservation. Paid plans retain unlimited simulation without a new counter.
- Studio background working CV and fact-ledger saves and private library creation/migration carry the originating account. A delayed migration stops when the account changes; it cannot reassign a prior account's private document to a new session.
- No production credentials, provider calls, schema migration, billing policy, or CI policy changes are required.

## Integration

Retain the local duplicate-submission lock and fail-closed ready/account checks from #438 while forwarding the originating actor to the shared simulation runner and usage refresh. No history or append-receipt behavior is replaced.

## Verification

- Unit: actor binding (including legacy compatibility), concurrent simulation gate/provider/refunds, latest usage snapshots across sign-out/account switch, shared Interview exclusion and lock release, billing actor mismatch.
- Disposable PostgreSQL / Playwright: competing final lifetime simulation reservations and idempotent refund; stale-account transcript creation/list/delete and AI calls rejected without data or usage mutation; existing conversation concurrency/ownership tests retained.
- Original responsive screenshots and full V4/Classic regression remain required. This is functional hardening, not a visual redesign.

## Boundaries

Existing provider execution cannot be cancelled by closing the panel or signing out. Same-tab mutual exclusion is not globally exactly-once provider execution: independent tabs may request separate work and server quotas remain authoritative. Existing transcript replay and conflict handling do not promise durable interactive AI cards across devices. A storage outage during refund can require reconciliation. These constraints are unchanged and are not represented as solved by this batch.
