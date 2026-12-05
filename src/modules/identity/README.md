# Identity bounded context

Public browser-safe contract: VerifiedActor. Server-only factory: createIdentityService. The application resolver owns verified-actor policy and reads a narrow session/account port on every invocation. Host composition connects Auth.js and Prisma. No plan, rollout, resource ownership, or test bypass policy belongs here.

R2.6.1 preserves the strict canonical actor semantics used by V4 and historical career-data access. The legacy canonicalUser entry point delegates to composition. Existing Classic guards and billing display reads retain their current contracts until R2.6.2; do not imply they already share the strict policy. Registration and token lifecycle remain later slices.
