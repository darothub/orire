# R2.6.2–4 — Identity completion

Builds on merged R2.6.1, PR #394 (`ce9d7cd26f0ca871eb0519d280d971f1f8bdf10e`). The three dependent slices are submitted together to avoid repeated full CI runs and PR handoffs. R2.6 acceptance remains pending full candidate CI and merge.

## R2.6.2: Shared session and access policy

The identity application resolver now returns authenticated verified/unverified state, or unauthenticated for missing, deleted, incomplete or stale-email identities. Classic write guards and verification status use that resolver. Billing display and usage reads allow a current unverified account to browse, while checkout and other write actions retain verified guards. Export and refine authorization also use the common write gate. Existing response codes and copy remain stable.

Auth.js/session and account storage wiring live behind the identity server facade in infrastructure. The three R2.6 composition-to-legacy exceptions are removed. Auth.js remains the JWT provider; account state is rechecked on each resolution. No global JWT revocation is claimed. The existing UUID-scoped synthetic Classic Playwright compatibility is composed separately; the strict canonical resolver used by V4 never enables it.

The StructureResponse type is moved out of its server route because browser imports otherwise reach the identity composition through route guards. This changes type imports only.

## R2.6.3: Recovery and verification concurrency

Token issuance replaces previous links in a serializable transaction. Consumption must win an atomic delete claim before returning an identity or mutating account state. Expiry is exclusive: a token is invalid at its expiry instant. Serialization conflicts alone are retried, at most three retries. Other storage errors propagate.

Password changes and verification updates occur in the transaction that claims the token, so failed writes roll back the claim. Password reset revokes other outstanding reset links. The unsafe reset consume-only helper and duplicated account-verification helper are removed. Magic sign-in retains Auth.js account/session behavior after its one-time exchange; failure after that exchange requires requesting a fresh link. No schema or session-provider change.

## R2.6.4: Signup and negative regressions

The database unique constraint settles concurrent normalized-email signup. A collision returns the existing 409 response. New accounts remain unverified, passwords remain hashed, and verification email delivery failures retain the existing 502 response and resend recovery path.

Unit tests cover canonical/session identity, concurrent magic claims, exact expiry, lost claims, bounded serialization retries and mutation failures. Database-backed HTTP regressions exercise real non-bypass account state, stale/deleted sessions, simultaneous password reset and verification, concurrent signup and simultaneous Auth.js magic exchanges. Existing full hosted browser tiers remain required. SMTP delivery and external OAuth providers are outside the hermetic regression claim.

Local verification: 881 unit tests and 7 configuration tests passed; TypeScript, lint (two pre-existing warnings), architecture boundary tests/check and fixed-baseline/predecessor dependency comparisons passed. Hosted PostgreSQL/browser acceptance remains required.

The hosted signup regression exposed deferred focus callbacks stealing password input into the email field. Both callbacks now preserve focus already moved by the user, and the regression checks both field values before submitting.

No production configuration, pricing or schema changes. Roll back this code as one compatible slice; no data rollback is needed.

## R2.6.5–6: Credential revocation and final acceptance

Password reset atomically increments the account session version with the credential update. Auth.js checks the database version on JWT resolution, including raw-auth callers; old or deleted identities are rejected. Pre-migration JWTs without a version are treated as zero, not upgraded. Credentials and magic exchange carry the version observed during authentication; OAuth reads the current version at fresh sign-in. Account deletion now uses strict current identity resolution while retaining deletion rights for unverified accounts. Additive migration must precede rollout. No claim of cancellation of requests already authorized before revocation, external OAuth revocation, or durable Stripe cancellation retry. Unit and browser regression coverage added; final hosted CI and merge pending.
