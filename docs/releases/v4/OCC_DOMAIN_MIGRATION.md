# OCC domain migration — R2.2

Decision: [ADR 0003](../../adr/0003-occ-domain-boundary-and-versioning.md). Baseline and legacy inventory: [R2.1](ARCHITECTURE_INVENTORY.md). The following are implementation gates, not completed engineering. Preserve the currently deployed beta behavior until an explicitly reviewed change replaces it.

## Migration sequence

| Step | Deliverable | Acceptance / rollback |
|---|---|---|
| R2.2 (this PR) | ADR, ownership, dependency and version rules, phased migration | Owner-approved direction; docs reviewed; no runtime change |
| R2.3a | Characterize existing V4 use cases and direct endpoints; capture UI evidence and API/ownership/plan/flag tests | Existing behavior preserved; add tests before deleting legacy coverage |
| R2.3b | Retire standalone entry points and launcher; simplify OCC4 shell only after dependency check; gate retained integrated endpoints strictly on V4 identity | Retired pages unavailable or guarded redirect; no legacy bypass; general Classic fallback retained; historical resources accessible per approved policy; rollback via previous compatible code/config |
| R2.4a | Define runtime-validated contracts, typed errors, engine manifest and public server facade; adapter around existing use cases | Contract/unit tests; no new public surface; no duplicate provider calls or charges |
| R2.4b | Move one vertical slice (prefer chat, then interview, match/advice and persistence) behind the facade; introduce versioned internal HTTP adapters only as needed | Legacy and new transport use same application logic; contract equivalence on synthetic data; migrate clients before deprecating; independent PR per slice |
| R2.5 | Consolidate host identity, policy and quota ports; remove redundant legacy access helper/config only after consumer and data access verification | Negative actor/ownership/plan/flag tests; Central Config changes separately approved; no client-supplied entitlement |
| R2.6 | Version agent prompts/policies, provider routing, factuality, evaluation and safe execution metadata | Grounding, malformed output, interruption, cost and real-provider smoke; genuine human evaluation gates unchanged |
| R2.7 | State/persistence consistency, historical resource access, schema compatibility | No destructive changes; ownership, concurrency, retention/deletion/export verified with R3/R4 |
| R2.8 | Stable errors, retry, timeouts and fault tolerance | No duplicate writes/charges; refund/reservation consistency; no raw sensitive errors |
| R2.9 | Enforce import boundaries, remove confirmed unused legacy code, reduce duplication | Typecheck, lint architecture checks, full regression; no blanket deletion by folder name |
| R2.10 | Dependency audit, final architecture validation and evidence | Exact candidate CI, architecture/contract tests, version traceability; no unapproved activation |

## Boundary enforcement plan

Introduce rules with the first module skeleton, not blanket restrictions against unmigrated code. ESLint no-restricted-imports can reject known forbidden package/alias imports from pure layers. Supplement with a TypeScript-aware dependency graph check that resolves aliases and relative imports, re-exports and type-only imports, reports cycles and forbidden layer crossings. Treat dynamic imports explicitly. Test the checker with positive and negative fixtures; add to required CI. Use server-only markers on facade/composition/adapters and a production build to catch client bundling. Do not claim an alias-only lint rule establishes complete isolation. Migrate existing callers incrementally through an allowlisted compatibility adapter; record each exception, owner and removal milestone, fail new violations. No checker or code move in this documentation PR.

## Resource compatibility and data

- Conversations, messages and career context are OCC domain resources; account lifecycle remains platform-owned. Keep existing IDs and owner relationships.
- Documents, version history, application tracker, export and billing are platform resources; preserve existing endpoints during migration.
- Preserve OccCareerProfile, OccAdviceRun and OccCoachingSnapshot and associated records until V4 historical access and retention decisions are verified. Retiring a route must not orphan a user's ability to exercise data rights. No table drops, bulk deletes or data copying to new stores in R2.
- Keep independent AI switch and existing plan policy; retire legacy allowlist only after safe transition and coordinated Central Config sync. Do not make an old allowlist an authorization source for integrated V4.
- Validate DTOs at transport and invariants at use case boundaries. Resource ownership and actor authorization apply to every mutation and read. Use stable error codes; never return raw Prisma/provider errors.

## Version and evidence checklist

- [ ] Define source engine manifest and test consistency with released contracts.
- [ ] Record initial candidate engine/contract/prompt/policy/evaluation identifiers; no stable tag before acceptance.
- [ ] Establish contract compatibility tests and consumer migration/deprecation policy.
- [ ] Add architecture boundary checks to CI with regression fixtures.
- [ ] Preserve relevant legacy API and browser regression assertions before retirement.
- [ ] Verify existing user data access, retention and deletion across migration.
- [ ] Establish version-aware, privacy-reviewed execution metadata and rollback evidence.
- [ ] Preserve human evaluation requirements (#241/#291), synthetic benchmark and score disclosure (#196).
- [ ] Verify exact release SHA, full CI and owner sign-off before public activation.

## Operational constraints

One repository and deployment remain. Deployments must pass existing configuration gate. Do not introduce production credentials in PR CI, new external endpoints, changes in paid entitlements, or standalone UI. No full rewrite. Each implementation PR has a narrow reversible scope, tests and evidence; if a slice cannot be migrated without breaking a current user journey, retain the adapter and document the blocker. Deferred R3/R5/R7/R8 operational checks remain mandatory.
