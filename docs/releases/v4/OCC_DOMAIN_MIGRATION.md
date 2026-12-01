# OCC domain migration — R2.2

Decision: [ADR 0003](../../adr/0003-occ-domain-boundary-and-versioning.md). Baseline and legacy inventory: [R2.1](ARCHITECTURE_INVENTORY.md). The following are implementation gates, not completed engineering. Preserve the currently deployed beta behavior until an explicitly reviewed change replaces it.

## Migration sequence (updated by ADR 0004)

The authoritative milestone numbering is now in [DDD context map](DDD_CONTEXT_MAP.md). OCC-specific safeguards below remain mandatory. R2.2 defines OCC architecture; R2.3 defines platform contexts; R2.4 introduces boundary enforcement before R2.5 retirement. R2.6–R2.8 consolidate identity, billing and documents as host ports. R2.9 introduces OCC manifest, contracts, facade and vertical slices (chat, interview, advice/match, persistence) with equivalent behavior and no duplicate execution or charges. R2.10–R2.12 cover applications, publishing/templates and privacy. R2.13–R2.15 cover orchestration, consistency, reliability, debt and final validation. Preserve historical access and regression assertions before retiring routes; no destructive migration. Roll back each small slice with compatible code/config; do not roll back schema blindly.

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
