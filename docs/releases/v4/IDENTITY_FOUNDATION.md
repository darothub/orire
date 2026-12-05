# R2.6.1 — Canonical identity foundation

Baseline 8f761ade7bf880a1c07051e5bf20250127bfd08a. VerifiedActor is a minimal DTO, not proof when supplied by a caller. Only the server-composed resolver may establish the actor. It validates session id/email and current stored email/verification, normalizes email, denies missing/deleted/unverified/stale identity, propagates infrastructure errors, and never caches request state or accepts a client-selected id.

The canonical compatibility function and current V4 composition use the same service. No production schema, flag, pricing, UI or session-provider change. The old composition-to-canonical exception is replaced by two explicit host adapter dependencies on Auth.js and Prisma; these are not hidden or waived. Existing Classic guard, verification-status and billing display contracts remain unchanged until R2.6.2. Password reset/magic/verification concurrency and signup are separate R2.6.3–4 work. No claim of global session revocation.

Acceptance: six new application regression cases, architecture and legacy dependency checks, existing unit and full hosted browser tiers. PR only after exact candidate/current main validation. Final CI consolidation remains separate. R2.6 remains open until all slices accepted.
