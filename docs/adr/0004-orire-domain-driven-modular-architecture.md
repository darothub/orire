# ADR 0004 — Orire domain-driven modular architecture

- Status: Accepted direction by owner; implementation and PR acceptance pending
- Date: 2026-12-01
- Builds on ADR 0001 (runtime), ADR 0002 (Tailor workflows), ADR 0003 (OCC domain and versioning).
- Context map and implementation plan: [DDD context map](../releases/v4/DDD_CONTEXT_MAP.md).

## Context

Orire V4 is a product platform with distinct identity, subscription, document, intelligence, job tracking, publishing and privacy responsibilities. Existing functionality spans Next.js routes/actions, src/lib services, React components, Zustand stores and a shared Prisma schema. Directory names are not reliable ownership boundaries. The owner wants strategic DDD and critical modular boundaries before formal V4 public launch, while preserving integrated OCC and retiring its separate UI.

## Decision

Adopt strategic DDD in an extractable TypeScript modular monolith, one repository and one existing deployment. Define bounded contexts and ubiquitous language before tactical refactoring. Keep PostgreSQL/Prisma physical storage shared but designate one logical writer for each resource or field. Do not create distributed services, independent databases, a new public API, message broker or blanket layer boilerplate. Presentation/navigation is a host layer, not a business domain.

| Context | Classification | Primary responsibility |
|---|---|---|
| Identity | Generic | Account identity, credentials, verified actor, sessions |
| Billing | Generic with product-specific policy | Subscription, entitlement, plan meters, payments, usage reservations |
| Documents | Core | CV editing, evidence ledger, version ownership, approved proposals |
| OCC | Core | Career intelligence, agent behavior, grounded advice, interviews, context |
| Applications | Supporting | User-owned job application and progress |
| Templates | Supporting | Template definitions, catalogue, rendering contract |
| Publishing | Supporting | Authorized export, artifacts and share-link lifecycle |
| Privacy | Cross-cutting supporting | Processing purpose, consent, lifecycle coordination and data rights |

Classification is a prioritization hypothesis, not a judgment of importance. Privacy/security are mandatory across every context. Context boundaries may be refined with evidence; document changes through successor ADRs.

## Module and dependency policy

Target src/modules/<context>/ with contracts, domain, application/ports, infrastructure and a public server facade as warranted by complexity. Pure catalogue modules need no artificial repositories or aggregate classes. Existing src/app remains Next transport/presentation; introduce src/composition for host wiring and src/platform for concrete shared technical adapters only as needed. A tiny src/shared contains stable primitives, not business policy or an unowned utility dumping ground. Keep existing presentation paths until migration proves a move useful.

- Presentation imports browser-safe contracts and client adapters, never server facade or persistence/provider internals.
- Next routes/actions invoke public use cases; derive actor and request context server-side, validate runtime inputs, map typed errors. Server actions are externally callable and must enforce the same policies.
- Domain and contracts are pure; no framework, ORM, provider SDK, environment or store dependencies. Application use cases depend on domain and inward ports, not concrete adapters.
- Cross-context collaboration goes through explicit public contracts or ports composed by host; no deep imports, direct cross-context writes, shared mutable stores or circular dependency graph. Type-only and relative/re-export imports do not escape this rule.
- Infrastructure implements ports, may use Prisma or external SDKs; composition root wires dependencies. Shared transactions may be coordinated by a defined host use case, never by bypassing ownership.
- Identity supplies authenticated actor; each owner checks resource authorization. Billing owns entitlement and accounting rules; consumers enforce authorized capabilities via ports. Privacy coordinates lifecycle; every resource owner implements its own export/deletion/retention obligations.
- OCC owns semantic career suggestions, not canonical document changes. Documents verifies approved proposal/base revision and commits. Reuse existing shared AI/refine/simulate behavior without forking.
- Explicitly distinguish job target description, job application record, and OCC conversation context. Minimize sensitive data passed across contexts.
- Keep provider, rate-limit, database, email, logging and configuration infrastructure separate from business ownership. Never expose secrets or sensitive content in logs.
- Preserve existing routes, data IDs, plan prices and behavior during migration except approved standalone OCC retirement or necessary defects.

## Communication and consistency

Prefer synchronous typed in-process commands/queries for immediate decisions (actor, entitlement, owned document snapshot). Use resource IDs and minimal DTOs, not Prisma rows. Use domain events only for justified decoupling. A synchronous in-memory event is not durable; billing webhook processing, external cancellation and account lifecycle work that must survive failures require persisted idempotency/workflow or transactional outbox with retries and reconciliation. No broker is required. Do not publish CV text, answers, email or credentials in event payloads. Define transaction boundary, deduplication key, failure/retry and ordering per use case. No external provider call inside a long database transaction. Use reservation/refund or reconciliation around non-transactional provider work.

## Versioning

Orire product SemVer remains independent of OCC engine SemVer per ADR 0003. Other internal modules do not need separate releases absent independent consumers. Version compatibility-sensitive contracts, CV schemas, template revisions, prompts, policy/evaluation revisions and database migrations separately. Keep existing unversioned routes compatible while migrating. No new version tags, packages or HTTP endpoints in this ADR.

## Acceptance before public launch

Critical use cases in each context have one owner, explicit interfaces and tested invariants. Introduce automated dependency enforcement before moving code; baseline legacy violations and disallow new ones. Test alias, relative, re-export, type-only and dynamic paths and cycles. Maintain user-visible behavior, billing, data and security across small reversible PRs. Gate any exception with owner, rationale and removal milestone. Full CI plus security, data lifecycle, billing, backup/restore, AI evaluation and operational release gates remain mandatory. Structural changes do not establish GDPR compliance or factual AI reliability.

## Alternatives and consequences

Reject a wholesale rewrite: high regression risk. Reject premature microservices: higher operational, transaction and network complexity. Reject cosmetic folder-only restructuring: no actual ownership enforcement. Modular monolith improves testability and future extraction but requires disciplined interfaces, ownership and integration tests. Choose a measured service split later only for justified scaling, compliance, ownership or external consumer requirements.

No runtime code, schema, credentials, feature flags or public access changes are part of this decision PR.
