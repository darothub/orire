# Identity bounded context

VerifiedActor is the browser-safe contract. The application resolver owns current account/session matching and verified access policy. Its ports read identity-owned fields on each invocation. Infrastructure connects Auth.js and Prisma through the public server facade; host composition selects strict canonical resolution or existing synthetic Classic test compatibility.

Classic guards, status and billing reads share sessionIdentity. Billing display allows current unverified accounts to browse; write gates require verified state. Strict canonical resolution never uses synthetic accounts. No billing, rollout or resource-ownership policy belongs here. Recovery/signup compatibility entry points remain in lib/auth and auth routes, with serializable lifecycle transactions; see IDENTITY_COMPLETION.md for acceptance and limits.

Session versions are identity-owned persistence state. Auth.js validates them at session resolution; reset increments them atomically with credentials. Account deletion uses strict current identity resolution, including current unverified accounts.
