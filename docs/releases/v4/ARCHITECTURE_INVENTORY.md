# V4 architecture inventory — R2.1

Baseline: d63982752d1f1527e1b2219160521990a66b24cf, 2026-12-01. Owner direction: retire standalone OCC; retain integrated V4 Copilot. This is a static inventory from the repository tree, selected source files and code search, not an exhaustive compiler-derived dependency graph or proof of unused code. Confirm transitive/dynamic references and run regression tests before deletions.

## Entry points and UI boundaries

| Entry point | Dependency | Disposition |
|---|---|---|
| /app | V4Home, V4Shell, home/v4, application/version services | Retain |
| /app/copilot | Occ4Workspace shell="v4", V4CopilotFrame and V4CopilotPanel | Retain |
| /app/studio, /app/studio/refine, /app/studio/simulate, /app/studio/interview | V4 Studio shell, CV/AI/Interview services and state | Retain |
| /app/library, /app/export, /app/plan | Shared document, export and billing services | Retain |
| /enter and proxy | V4 rollout, verified identity, redirect logic | Retain |
| /occ | OccWorkspace, requireOccAccess | Retire standalone route |
| /occ/preview | Occ3Preview, requireOccAccess | Retire standalone route |
| /occ/v4 | Occ4Workspace legacy shell, requireOccAccess | Retire route, retain shared UI |
| Classic WorkspaceApp | OccEntry launcher calls /api/occ/access and links /occ and V4 home | Remove standalone launcher; preserve general Classic fallback until separately approved |

src/components/occ and occ3 are retirement candidates, not blanket deletion targets. src/components/occ4 contains V4 dependencies: Occ4Workspace, Editor, Review, Refine, Export, Templates, Library, Applications and occ4.css. Inspect branches conditioned on shell before simplifying. Retain all imported UI primitives, template registry, CV schema/ingest, export, AI, library actions, usage/CV/target/UI stores and CloudSync. No general Classic workspace removal is authorized.

## API boundary inventory

| Endpoint under /api/occ | Current guard | Target |
|---|---|---|
| access | requireOccAccess | Retire with launcher |
| coach | requireOccAccess | Legacy candidate, verify distinct /api/ai functionality unaffected |
| general-review | requireOccAccess | Legacy candidate |
| profile | requireOccAccess | Assess historical data access before retirement |
| runs | requireOccAccess | Assess historical data access before retirement |
| runs/[id] | requireOccAccess | Assess historical data access before retirement |
| runs/[id]/decision | requireOccAccess | Legacy candidate, preserve history |
| chat | requireSharedOccUser + AI flag + plan meter | Retain; V4-only gate |
| interview | requireSharedOccUser + AI flag + meter/budget | Retain; V4-only gate |
| advise | requireV4Career | Retain; V4-only Career gate |
| match | requireV4Career | Retain; V4-only Career gate |
| applications | requireSharedOccUser | Retain; V4-only gate |
| applications/[id] | requireSharedOccUser | Retain; V4-only gate |
| versions | requireSharedOccUser | Retain; V4-only gate |
| versions/[id] | requireSharedOccUser | Retain; V4-only gate |
| conversations | requireV4Career | Retain; V4-only Career gate |
| conversations/[id] | requireV4Career | Retain; V4-only Career gate |
| conversations/[id]/snapshots | requireV4Career | Preserve historical coaching data and verify V4 compatibility before deciding endpoint retirement |

requireV4Career currently calls requireSharedOccUser; consolidation must cover indirect callers. Existing API names need not change. Retain independent ORIRE_OCC_ENABLED AI switch; retire ORIRE_OCC_BETA_EMAILS only after no live consumers and coordinated Central Config cleanup. Do not change production flags in a code PR. Do not expose retired routes as unguarded redirects; use strict V4 authorization, then route eligible users to /app/copilot or return not-found for ineligible users. Retired API calls must not mutate data.

## Service and persistence boundaries

Observed V4 dependencies in src/lib/occ include chat, interview, recommendations, match, document-validation, versionPatch, applicationSave, conversationSave, budget, context and coachingSnapshot. Preserve their transitive imports and unit tests. Preserve evaluation fixtures, real human review requirements and release gates. Review other legacy orchestration, composer, profile, decision, snapshot and evidence modules individually; no removal solely by directory name.

V4 Home reads application/version endpoints; Copilot uses advice/match, conversation CRUD, chat, interview API helper, versions, applications, shared refine and cover-letter APIs, parsing and library actions. V4 Library uses shared document/library store and server actions. V4 Studio/Refine/Simulate/Export/Plan depend on existing CV, AI, template, export and billing code. V4 navigation and Classic fallback remain separate from standalone OCC retirement.

| Model | Boundary |
|---|---|
| Document, OccCvVersion | Shared CV and version data; retain |
| OccApplication | V4 application records; retain |
| OccConversation, OccMessage | V4 and historical sessions; retain |
| OccCareerProfile, OccAdviceRun | V4 advise route reads optional saved profile and can create advice record; retain and assess |
| OccCoachingSnapshot | Conversation detail validates and returns historical snapshots; preserve data and review access/consent |
| User, Entitlement, UsageCounter, RefineRun, ConsumedRefineRun, ExportEvent | Shared identity, plans, usage and document operations; retain |

No destructive schema change in retirement. Historical data compatibility, ownership, retention and export/deletion belong to R3/R4. Verify whether previously saved transcripts and structured snapshots are actually rendered in V4; data preservation alone does not prove user access.

## Regression transition

Existing e2e/v4-rollout.spec.ts tests Classic Career compatibility explicitly; replace that expectation only after retiring the legacy policy. e2e/v4-copilot.spec.ts covers V4 navigation, mocked replies, quota message, real saved transcript persistence and interview UI. Its mocked AI calls do not verify live API enforcement. Preserve existing e2e/occ.spec.ts API ownership and versioned-CV assertions in V4-targeted tests before retiring standalone UI specs. Map each occ3 spec's security, privacy, accessibility, interruption, retry, context continuity and grounding assertions to equivalent supported V4 behavior; do not blindly delete all tests or reduce security coverage. CI focused OCC suite and full regression selection require coordinated updates.

Minimum R2.5 retirement acceptance:
- Retired standalone pages and launcher unavailable, eligible legacy links handled safely if redirects are used.
- V4 Copilot works; Home/Studio/Library/Export/Billing and general Classic fallback unaffected.
- Direct V4 APIs reject anonymous/unverified/non-allowlisted users, including legacy-only Career users; off mode blocks V4-only services.
- Free/Pro/Career meter and advanced Career entitlement behavior verified; AI flag independent.
- Existing owned conversations, CV versions, applications preserved; no schema drop.
- Lint, typecheck, unit, build and full Playwright green; desktop/mobile visual evidence for changed navigation.
- Defer profile/run/snapshot endpoint retirement until historical data access/retention has a verified replacement or explicit approved disposition.

## Findings and phase boundaries

F015 product ambiguity resolved by owner direction; technical entitlement verification remains R4/R5. F016 P1 legacy authorization consolidation requirement; F017 P2 dual shell complexity; F018 P2 obsolete launcher; F019 P1 preservation requirement for historical data; F020 P2 regression migration risk. These are retirement risks, not proof of exploitation or data loss. Detailed security findings remain access-controlled.

R2.1 records static mapping. R2.2 defines OCC architecture in ADR 0003. R2.3 expands strategic DDD in [ADR 0004](../../adr/0004-orire-domain-driven-modular-architecture.md). Retirement is R2.5 after foundation R2.4; see [context map](DDD_CONTEXT_MAP.md) for authoritative roadmap and [OCC migration plan](OCC_DOMAIN_MIGRATION.md) for OCC constraints. No production activation or database mutation in these documentation milestones.
