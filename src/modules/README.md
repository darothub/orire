# Domain modules

ADR 0004 defines identity, billing, documents, occ, applications, templates, publishing and privacy. Each owns its business rules. The initial foundation does not move existing production code. Add browser-safe contracts/index.ts, server.ts public facade and inward layers only when a use case is migrated. Existing lib and route implementations are transitional; do not add cross-context private imports. Run npm run architecture:check and npm run architecture:test. See docs/releases/v4/DDD_CONTEXT_MAP.md.
