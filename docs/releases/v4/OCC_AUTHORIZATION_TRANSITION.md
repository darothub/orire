# R2.5.2 — Strict V4 authorization

Baseline PR #382, main b41232153edbfe5887e5a2089c11ac31c46fa071, CI 46778022624 success.

## Policy

All retained V4 resource routes require canonical verified identity and explicit V4 rollout eligibility. The legacy Career allowlist and isolated legacy fixture bypass no longer confer access to retained services. No new public URLs or response contracts.

| Route | V4 gate | Additional gate |
| --- | --- | --- |
| applications, applications/[id] | requireV4User | owned resource |
| versions, versions/[id] | requireV4User | owned resource, existing version conflict checks |
| chat | requireV4User | independent AI switch, rate limit, plan meter |
| interview | requireV4User | independent AI switch, rate limit, existing plan meter and daily budget |
| advise, match | requireV4Career | AI switch, Career entitlement |
| conversations, conversations/[id], conversations/[id]/snapshots | requireV4Career | existing AI switch, Career entitlement, ownership and snapshot consent |

All verbs inherit the corresponding gate. Existing access, coach, general-review, profile, runs, runs/[id] and runs/[id]/decision still use standalone authorization; their retirement or historical data disposition is R2.5.3–R2.5.5. No general Classic workspace removal. Keep ORIRE_OCC_BETA_EMAILS until coordinated removal; do not alter production flags.

## Regression and compatibility

Retained resource API tests use real isolated Postgres and canonical verified identity. Rollout matrix covers off/beta/public, exact beta eligibility, stale identity, unverified and legacy-only Career denial. Plan checks cover Free/Pro/Career, independent AI switch, exhausted Free/Pro chat, Free interview denial and exhausted Pro interview questions. Positive AI replies remain mocked browser evidence, not proof of live provider operation. The legacy focused suite uses explicit public V4 and verified fixtures to keep behavioural assertions running while old pages exist; this does not create a production authorization bypass. Full default tier still uses original fixture defaults.

Important: legacy-only users can still load the old standalone page but retained calls now fail; R2.5.3 must retire navigation and pages promptly. Do not widen V4 rollout just to restore legacy UI. If a legacy cohort is actively using those pages, coordinate retirement and historical access before deploying this change to production. Data is not deleted; UI access to historical snapshots/profile/advice remains unresolved. Production hosting auto-deployment containment is an outstanding operational gate.

## Outstanding findings

- P1: interview feedback currently accepts client-supplied question/turn/answer without binding to a server-issued metered question. Daily budget and rate limits remain. Review replay and metering in R2.7/R2.9; do not claim complete allowance integrity.
- P1: application documentId ownership on create is not explicitly checked; address in R2.10/R4. No confirmed disclosure.
- P1: transcript replacement deletes previously consented snapshots; assess retention and restoration before legacy retirement.
- P2: legacy-only UI/API mismatch during transition; no new customer rollout until retirement and historical access gates are complete.
- P2: supplemental OCC3 failures documented in transition matrix are not resolved by this PR.

Fresh CI required before accepting R2.5.2. No schema or production configuration changes.
