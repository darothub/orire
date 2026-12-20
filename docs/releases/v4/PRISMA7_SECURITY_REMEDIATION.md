# Release security remediation — batch 3 (Prisma 7)

Reviewed 2026-12-20 against `fdbd1035befd9f915d2f606b7f1fa430d3dfe50a` (batch 2 merged). This batch targets the remaining Prisma CLI/config dependency findings.

## Registry audit evidence

| Scope | High before → after | Total before → after |
| --- | ---: | ---: |
| Complete dependency graph | 4 → 0 | 4 → 0 |
| Production dependency graph | 4 → 0 | 4 → 0 |

Commands: `npm audit --json` and `npm audit --omit=dev --json`. Critical, moderate and low counts remain zero. These are registry findings for resolved package entries, not proof of application security; rerun the audit before rollout. The lockfile resolves Prisma CLI, client and PostgreSQL adapter at 7.10.1. Prisma 7 resolves the affected deepmerge-ts dependency to 8.0.2, but its config package still pins vulnerable Effect 3.20.0. Scope the override to `@prisma/config` alone, pinning patched Effect 3.22.1; remove the override when an upstream stable release resolves a patched version and passes the same gates. No global override, forced downgrade, advisory suppression or peer bypass. Clean install and credential-free client generation verified.

## Compatibility and operational changes

- Use the official PostgreSQL adapter, sharing one factory across the server singleton, E2E and Node maintenance scripts. Retain the supported legacy `prisma-client-js` generator and existing module imports for this migration; plan the newer generator separately before legacy support is removed. Follow the [Prisma 7 upgrade guide](https://www.prisma.io/docs/orm/more/upgrade-guides/upgrading-versions/upgrading-to-prisma-7).
- Runtime requires explicit `DATABASE_URL`; migration tooling loads `.env` and prefers `DIRECT_URL`, falling back to `DATABASE_URL` for local setups. Generation does not require either. No credentials, models, tables, migration files or production configuration are changed here.
- Preserve the URL host, TLS settings and schema selection, explicitly map legacy pool limits, use a conservative default of five connections per pool, and use the shorter nonzero connect/acquire deadline (five seconds by default). Preserve idle and lifetime controls. The pg adapter uses unnamed queries; remove the old engine-specific `pgbouncer` parameter. Prisma 7 uses the driver's TLS validation rather than loosening certificate checks. Confirm the Neon pooled runtime and direct migration URLs in staging before production rollout; measure connection saturation, latency and error rates there.

## Validation and rollback

- Local clean dependency install, client generation, lint, Next route type generation, TypeScript, 1,010 Vitest tests (162 files) and seven config tests passed with a synthetic nonconnecting loopback URL. Four new tests cover adapter initialization, configuration and invalid inputs. A first full CI run exposed a real raw-query serialization abort with nested Prisma 7 adapter metadata; preserve the bounded retry of confirmed aborted transactions, adding unit coverage and a deterministic disposable-Postgres SQLSTATE test. Do not retry unrelated SQL errors or ambiguous commits. Existing Vite compatibility warning retained.
- Local disposable PostgreSQL could not initialize because the execution sandbox denies shared-memory allocation. Do not substitute any real database. Full GitHub CI applies the unchanged migrations to disposable PostgreSQL and runs existing E2E checks plus a new real adapter transaction commit/rollback test. Obtain authoritative feature and PR evidence before merge; retain existing independent main and visual evidence gates.
- No database schema change or reverse migration is required by this PR. Application rollback is a redeploy of the prior lockfile/client build, with its known audit findings; it is emergency-only. Before production activation, rehearse old-client read/write compatibility against a disposable migrated staging copy, verify direct migration status, confirm a current backup and restore plan, and verify Neon TLS/pool behavior. These operational checks are not claimed complete by a local unit test or CI transaction rollback.
- No production data was accessed or changed; no deployment or activation was performed. No intended UI changes. All remaining operational and human acceptance gates in [OCC final acceptance](OCC_FINAL_ACCEPTANCE.md) still apply.

See [batch 1](DEPENDENCY_SECURITY_REMEDIATION.md) and [batch 2](DEV_TOOLCHAIN_SECURITY_REMEDIATION.md).
