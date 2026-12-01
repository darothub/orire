# ADR 0003 — OCC domain boundary and versioning

- Status: Accepted in principle by product owner; implementation and PR acceptance pending
- Date: 2026-12-01
- Related: [ADR 0001](0001-backend-runtime-typescript-with-java-later.md), [ADR 0002](0002-tailor-hub-refine-coach-simulate.md), [R2.1 inventory](../releases/v4/ARCHITECTURE_INVENTORY.md)

## Context

Orire V4 integrates OCC through /app/copilot and Studio Interview. The older /occ, /occ/preview and /occ/v4 routes use overlapping components, APIs and persistence. Removing the standalone experience must not remove the reusable career intelligence domain. Existing V4 plan meters supersede the historical standalone Career-only policy. The separate OCC AI feature switch and independent evaluation gates remain mandatory.

## Decision

Adopt an extractable modular monolith: OCC is a server-side resource/domain service within the existing TypeScript/Next.js deployment, independently versioned at source and contract level, not independently deployed today. Orire V4 is the sole supported OCC user experience. General Classic fallback remains outside this retirement. No new public/partner API, separate identity, database, billing, or microservice is authorized.

### Domain ownership

| Orire platform | OCC domain |
|---|---|
| Auth, verified identity, rollout, plan, entitlements, usage accounting | Career intelligence, use cases, agent selection and orchestration |
| CV documents, templates, application tracker, export and sharing | CV evidence analysis, grounded proposals, matching, interview feedback |
| Account lifecycle, consent, retention and deletion guarantees | Career context, conversational resources, advice and evaluation semantics |
| UI navigation, accessible interaction, explicit confirmation and document writes | Typed outcomes and proposals, factuality policy, output validation and evaluation |

OCC owns semantics of its conversations, career profiles, advice runs and coaching snapshots; platform account lifecycle owns deletion/export guarantees. Physical Prisma storage remains shared. Document and application records remain platform resources, including existing OCC-named version/application tables until separately reviewed. CV changes remain proposals until a user explicitly approves; platform must verify ownership and base version, handle conflicts and commit atomically. Reuse existing shared refine, simulation and CV guard capabilities through ports rather than fork business logic. Do not require all Studio features to depend on OCC during this migration.

## Target boundaries

Suggested destination: src/modules/occ/ (introduced incrementally; no wholesale move).

- contracts: pure serializable, runtime-validated request/response types, stable errors, explicit resource identifiers; safe to import from UI when no server dependency.
- domain: pure career rules, value objects, invariants and evidence policies.
- application: use cases, orchestration and ports for actor policy, quota, documents, persistence, providers, clock/IDs and audit metadata.
- agents: versioned prompts, parsing, routing and factuality policy using domain and provider ports.
- infrastructure: server-only Prisma, provider, meter and platform adapters; no UI imports.
- evaluation: synthetic fixtures, genuine human review workflow, regression and release evidence; not a second production runtime.
- public server entry point: typed facade and composition root; only the host composes adapters.

Dependency direction: UI -> contract/client adapter -> transport (Next route/action) -> OCC public facade -> application/domain/agents. Infrastructure implements inward ports; only the composition root wires concrete adapters. Domain and contracts must never import Next.js, React, Zustand, Prisma, provider SDKs, platform UI, env or global mutable state. Application must not depend on concrete database/provider adapters. Platform and OCC exchange stable DTOs and interfaces, not Prisma rows or store instances. No cyclic imports, cross-domain deep imports or browser imports of server-only modules. Feature gate and actor/entitlement checks are server-side and fail closed; do not trust account IDs, plan, ownership or version supplied by clients. Data access is tenant-scoped and rechecks ownership. Preserve quota/budget reservation/refund semantics and independent AI disable control. No duplicate authorization implementations or fallback to legacy OCC access after retirement.

## Versioning policy

Separate four kinds of version:
- Orire product SemVer (planned 4.0.0): UI and platform release.
- OCC engine SemVer: independent behavior/package revision. Candidate initial 1.0.0 only after baseline compatibility and acceptance; prior OCC 2/3/4 UI labels are historical, not engine release versions.
- OCC HTTP contract major (candidate v1): stable transport schema, not engine version. Additive compatible fields may remain v1; breaking changes require v2, explicit client migration, deprecation and rollback plan.
- Prompt, policy and evaluation revisions: immutable identifiers tied to reviewed source and benchmark. Persisted resource schema versions are separate from all of these.

Use a single engine manifest (version, contract compatibility, prompt/policy/evaluation IDs) in source. Each release records Orire commit/tag, OCC version, manifest revision, supported contracts and CI/evaluation evidence. Use scoped tags such as occ-v1.0.0 only after approved release; a tag is not a separate deployment. Engine major: breaking public facade or material incompatible behavior; minor: backward-compatible capability or intentional observable behavior change; patch: compatible correction. Behavioral changes require evaluation regardless of number. Never infer version from UI shell or use user-provided engine version as an authorization switch. Avoid claiming reproducibility of probabilistic provider output.

Record bounded non-content execution metadata where justified: opaque run/correlation ID, engine/contract/prompt/policy/evaluation revision, agent, provider/model identifier, outcome, latency and usage. Never log CV/JD/answer, prompts containing user data, credentials, emails, raw provider response or unnecessary identifiers. Define retention, access and deletion before persisting; R4/R8 review. Version IDs are traceability, not evidence that a model is factual. No schema change in this ADR.

## Resource contract rules

Keep /api/occ/* working during migration. Add versioned transport only after contract tests and compatibility plan; candidate /api/occ/v1/* is internal to Orire, not an external developer offering. Resources include conversation and messages, interview question/feedback, match and advice; platform document/application endpoints remain compatible and may later move to platform APIs. Versioned envelopes use explicit schemas, bounded input/output, stable error codes and correlation identifiers; do not serialize internals or provider errors. Map existing status codes (401/403/404, 402, 413, 429, 5xx) deliberately; preserve current clients until migrated. For state-changing operations, establish idempotency and transactional ownership checks where required. No duplicate provider execution or double charging through compatibility adapters.

## Alternatives and consequences

- Absorb OCC into V4 UI: rejected; couples intelligence to presentation and obscures behavior versioning.
- Separate microservice now: rejected; adds network failures, service auth, operational cost and distributed transactions before measured need.
- Modular monolith: chosen; faster migration and one deployment; independence is logical, not runtime isolation. Requires explicit boundaries, contract tests and import enforcement.

Revisit extraction only with measured scaling/latency or isolation requirements, external consumers, release cadence constraints or operational ownership that justify cost. Reassess ADR 0001 before selecting a different runtime. Any extraction must preserve tenant isolation and privacy, with authenticated service calls, explicit contracts and migration/rollback.

## Acceptance and implementation

See [OCC migration plan](../releases/v4/OCC_DOMAIN_MIGRATION.md). This ADR defines the target, not proof of current conformance. R2.2 documentation introduces no runtime changes, flags, tags, version declarations, schema migrations or public API. Subsequent PRs implement incrementally; no public activation without existing R3–R12 gates and genuine human evaluation where applicable.
