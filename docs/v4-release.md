# V4 release switches

Server-side only. The master switch must be exactly `true`. The rollout mode is `off`, `beta` or `public`; invalid modes are disabled. Missing mode defaults to beta for compatibility with existing allowlisted deployments. A missing or blank beta list grants no V4 access. Public mode requires explicit configuration.

| Variable | Effect |
|---|---|
| ORIRE_V4_ENABLED | Master switch for the /app workspace and /enter |
| ORIRE_V4_ROLLOUT_MODE | Explicit rollout policy |
| ORIRE_V4_BETA_EMAILS | Exact normalized beta identities |
| ORIRE_OCC_ENABLED | Independent AI capability switch |
| ORIRE_OCC_BETA_EMAILS | Existing Classic OCC cohort |

V4 requires a verified canonical database identity matching the authenticated session. Classic OCC remains separately authorized. Shared OCC endpoints continue to serve eligible Classic accounts, including chat, applications, versions, interview, advice, match and conversations. The historical /occ/v4 preview remains a Classic OCC route, not the /app release.

## Rollout and rollback

Before merge or deployment, verify the effective production master flag and intended cohort in Central Config and Vercel. Existing enabled deployments without a mode remain beta-only; existing implicit public access must be explicitly approved and configured before migration. Do not expand access during release preparation.

For beta set master true, mode beta and the intended nonempty allowlist. For public launch use mode public only after release approval. For emergency containment set master false or mode off and redeploy with the updated environment; verify /enter and /app deny access. Shared Classic services are intentionally not disabled by this switch. Disable the independent OCC flag if AI containment is required, subject to owner approval.

## Home-page redirect (and the hidden classic escape hatch)

- `src/proxy.ts` runs before `/` renders. A browser with an Auth.js session cookie goes to `/enter`; anonymous visitors still get the static landing page.
- `/enter` runs the real gate (`requireV4User`: verified email, beta list, flags) and redirects to `/app`, or to `/app/plan` with the query after a Stripe return. If the account can't use v4 it goes back to `/` and sets `orire_v4_skip` for 10 minutes so there is no loop.
- There is no Classic link in the UI. `/?classic=1` still works for support and rollback: the proxy sets `orire_classic` for a year and the old app shows. Opening any v4 page clears it.
- Rollback requires a deployment with updated environment configuration: set `ORIRE_V4_ENABLED` to anything but `true` and the proxy stops redirecting.
- The landing-page buttons are unchanged: they open sign-in, and the redirect takes over once the person is signed in.

## Plan and billing

- `/app/plan` is the v4 page for subscribing, switching, cancelling, resuming and updating the card. It reuses `PlanPanel` and the same server actions as the current app.
- Every "See plans" and upgrade link in v4 points there. `/pricing` stays the public page.
- Stripe still returns to `/?billing=...`. The home page forwards those visits to `/app/plan` with the query, so the result notice shows on the plan page.
