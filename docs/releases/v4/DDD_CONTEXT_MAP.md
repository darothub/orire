# Orire V4 strategic DDD context map — R2.3

Decision: [ADR 0004](../../adr/0004-orire-domain-driven-modular-architecture.md); OCC-specific [ADR 0003](../../adr/0003-occ-domain-boundary-and-versioning.md). Source inspection baseline: 6fc796c883314185189cbb4b0e11def21a00b4b8; architectural parent 1aff282ca33611c50b924250ea36c807c7b13515. This is a proposed logical ownership map based on static repository inspection, not an exhaustive call graph, schema migration, or certification.

## Context map

| Context | Ubiquitous language and candidate aggregate boundaries | Existing implementation / physical data | Invariants |
|---|---|---|---|
| Identity | Account identity, verified actor, session, credential; User identity root, sessions/tokens separate lifecycle resources | lib/auth, api/auth, User identity fields, Account, Session, VerificationToken, PasswordResetToken, EmailVerificationToken, MagicLinkToken | Canonical verified identity, expiry, revocation, no client-supplied actor |
| Billing | Plan, subscription, entitlement, usage period, reservation, payment event; entitlement and counter roots | lib/billing, lib/plan, lib/entitlement, billing/usage actions, billing webhook, Entitlement, UsageCounter, ProcessedWebhookEvent, ConsumedRefineRun accounting | Atomic quota reservation, idempotent verified webhook, no duplicate charges, consistent entitlement |
| Documents | CV document, immutable revision, working CV, evidence ledger, approved change proposal; document root with revision/base reference | lib/cv, lib/ingest, lib/tailor, cv/library/facts actions, Document content and revision, OccCvVersion, User.activeDocumentId and User.factLedger | Owned document, explicit approval, stale base rejection, atomic change/version creation, no invented confirmed facts |
| OCC | Conversation, message, career context, advice run, coaching snapshot, interview feedback; conversation root plus separately bounded runs/profile | lib/occ, api/occ, integrated Occ4Workspace, OccConversation, OccMessage, OccCoachingSnapshot, OccCareerProfile, OccAdviceRun | Actor and capability authorized, grounding, bounded history, explicit data processing, independent engine version |
| Applications | Job application, employer label, target role, status, associated CV reference; application root | api/occ/applications, lib/occ/applicationSave, OccApplication, V4Home and Occ4Applications | Owner-only access, validate status and document reference; no invented transition constraints |
| Templates | Template definition, style configuration, revision, rendering compatibility; lightweight catalogue | lib/templates, components/templates, document style/template references | Stable supported template ID/revision, deterministic compatibility, no private data ownership |
| Publishing | Export request, format, share link, revocation; share lifecycle and export accounting record | lib/export, lib/share, library actions, cv/[token], Document.shareToken/sharedAt/lastExportedAt, ExportEvent | Explicit share authorization, revocation, valid export allowance, no private document leak |
| Privacy | Data subject, processing purpose, consent, retention, access/export request, deletion workflow; proposed lifecycle coordinator | lib/consent, lib/legal, lib/lifecycle, account actions, LifecycleEmail; consent and lifecycle state need inventory | Complete scoped access/deletion, documented retention exceptions, recoverable external cleanup, no secret export |

An aggregate is a transaction/invariant boundary, not necessarily a table or class. Candidate roots require validation against actual transactions before implementation. User and Document remain physically shared during migration; designate logical writers at field level. Identity owns User identity attributes; Documents owns activeDocumentId and factLedger; Publishing owns share lifecycle fields through a controlled Documents persistence port. Do not write another context's fields directly from UI or route handlers. RefineRun is existing shared workflow history: Documents owns accepted CV changes, Billing owns consumption, OCC owns intelligence outcome where migrated; designate a single writer for RefineRun after tracing current refine flow, not a speculative split. LifecycleEmail is a processing/notification record; Privacy owns lifecycle coordination, platform email adapter delivers. Existing template metadata is not a reason for a separate table. Interview sessions and durable deletion requests are conceptual until actual persistence design is accepted.

## Cross-context relationships

| Upstream owner -> consumer | Contract / direction |
|---|---|
| Identity -> all protected use cases | Authenticated actor DTO, host-derived; resource owners enforce ownership |
| Billing -> OCC, Documents, Publishing | Capability check and reservation/commit/refund port; no replicated meter rules |
| Documents -> OCC | Owned read-only CV snapshot and base revision; no direct cross-context writes |
| OCC -> Documents | Grounded change proposal; host invokes explicit user-approved document command |
| Documents -> Applications | Owned CV reference, validate association and handle deletion |
| Templates -> Documents, Publishing, presentation | Catalogue and rendering contract; no account data |
| Documents -> Publishing | Authorized snapshot and share-field persistence port |
| Privacy -> every resource owner | Coordinated export/delete/retention contract with completion evidence |
| Platform -> all | Narrow clock, IDs, database transaction, email, AI provider, observability adapters; no shared business policy |

Host composition orchestrates two-way interactions without creating cyclic imports. Use minimal DTOs and explicit commands/queries; no Prisma rows, raw prompts or Zustand instances across boundaries. Domain events are optional; durable workflow/outbox only when delivery must survive failure. Keep one database and current deployment.

Example: server obtains actor, verifies capability and reserves usage, requests an owned CV snapshot, invokes OCC analysis, validates result and finalizes/refunds usage according to the existing policy. User reviews proposal. A separate Documents command checks actor, proposal provenance and base revision and applies approved changes atomically. No AI call inside a long DB transaction. No browser-controlled authorization or automatic application of suggestions.

## Data lifecycle and release gates

Each owner must provide a complete inventory of personal data, processing purpose, access/export, deletion/retention behavior and external processor dependencies. Privacy coordinates account-wide requests and reports completion/failure; do not infer complete deletion from one cascade or a successful local delete. Verify account export coverage for all owned resource classes, and durable recovery for failed external subscription cancellation. Use explicit allowlisted DTOs excluding password hashes, credentials, session/OAuth/reset tokens and unnecessary share secrets; scope nested records to actor, bound exports, review lawful retention and provider deletion separately. Do not publish detailed security findings or customer data in public repository.

## Incremental R2 roadmap

| Milestone | Scope and acceptance |
|---|---|
| R2.1 | Static dependency inventory (PR #373 merged to main) |
| R2.2 | OCC ADR and migration plan (PR #374 merged to inventory branch; main integration still required) |
| R2.3 | ADR 0004, context map, ownership and migration acceptance (this PR) |
| R2.4 | Module foundation: public contracts, server-only facades, composition, small shared primitives, TS-aware import/cycle enforcement with fixtures and CI; baseline exceptions with owner/removal milestone |
| R2.5 | Retire standalone OCC entry points/launcher and obsolete authorization path only with V4 regression parity and historical data access plan; keep general Classic fallback |
| R2.6 | Identity: one canonical verified actor contract, signup/recovery/session and negative access tests; no duplicated identity policy |
| R2.7 | Billing: central plan/entitlement/reservation policy, webhook dedupe, concurrent meter and failure/refund tests; no price changes |
| R2.8 | Documents: ownership, revision/proposal approval, stale conflict, fact ledger, CV/library and import regression; no schema drops |
| R2.9 | OCC: facade, engine manifest, versioned contracts, migrate chat then interview/advice/match/history, provider and grounding tests; independent evaluation unchanged |
| R2.10 | Applications: owned CRUD and CV reference, status and deletion compatibility tests; preserve IDs |
| R2.11 | Templates and Publishing: catalogue/rendering, PDF/Word, export metering, explicit sharing and revocation regression |
| R2.12 | Privacy: complete resource inventory, allowlisted access/export, coordinated deletion/retention, recoverable billing cleanup; validate with R3/R4 |
| R2.13 | Cross-context orchestration: explicit ports and transactions, justified events only, durable idempotency for critical external side effects |
| R2.14 | Reliability: stable errors, cancellation/retries, concurrency, reservation/refund, state consistency and privacy-safe observability |
| R2.15 | Architecture regression, dependency/security/debt audit; no unapproved boundary exceptions or critical regressions; exact candidate evidence |

Every implementation PR is small and reversible. Characterize existing behavior before moving code. Retain compatibility adapters until all callers migrate and negative tests pass. No independent microservices, new database, broker, public API or new feature scope. Preserve full lint/typecheck/unit/build/Playwright evidence; visual evidence for UI changes. The formal public launch requires R3–R12 acceptance, not just modular architecture. Independent AI evaluation (#241/#291), estimated score disclosure (#196), and transferred deployment/rollback/isolation gates remain mandatory.

## R2.3 acceptance

- [x] Identify eight bounded contexts and distinguish presentation/infrastructure.
- [x] Map existing routes/libraries/models and candidate aggregate boundaries.
- [x] Define logical field ownership, cross-context contracts and ubiquitous language.
- [x] Document dependency direction, versioning and consistency rules.
- [x] Establish staged migration and domain-specific acceptance criteria.
- [ ] Review/merge ADR and context map into main, including ADR 0003 dependency.
- [ ] Implement and verify runtime boundaries in subsequent milestones (not part of documentation acceptance).
