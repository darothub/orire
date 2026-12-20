# Release security remediation — first batch

Reviewed 2026-12-19 against `c5738cd93763b131c288ce16b84eb7a0060982a4` (Batch 10 merged). This batch targets the urgent production dependency findings and compatible lockfile updates. The wider release decision remains NO-GO until the remaining security and operational gates are satisfied.

## Audit evidence

Fresh npm registry audit of the baseline and candidate lockfiles, using `npm audit --omit=dev --json` for production-dependency findings and `npm audit --json` for the whole graph. Counts refer to affected dependency entries (including propagated findings), not unique advisories or demonstrated exploitable application paths.

| Scope | Critical before → after | High before → after | Moderate before → after | Total before → after |
| --- | ---: | ---: | ---: | ---: |
| Production dependency graph | 1 → 0 | 10 → 4 | 2 → 0 | 13 → 4 |
| Complete dependency graph | 5 → 3 | 11 → 4 | 12 → 3 | 28 → 10 |

Registry advisory results can change. A clean install was verified without `--force`, `--legacy-peer-deps`, suppressing audit results, or excluding optional dependencies globally.

## Changes

- Upgrade pinned Next.js and its ESLint configuration from 16.3.7 to 16.5.3 (same major). The registry identified this as a non-major remediation. React versions, deployment flags, schema and runtime environment contracts remain unchanged.
- Refresh compatible transitive dependencies within existing declared ranges, including DOMPurify, qs, semver, source-map-js, cross-spawn, minimatch, Zod and the TypeScript ESLint toolchain. The resolved versions are recorded in the lockfile.
- Upgrade the app's own transactional SMTP transport from Nodemailer 8.0.11 to 10.6.8 through the explicit npm alias `orire-smtp`. Auth.js currently supports Nodemailer 7/8 only for its optional, unused Nodemailer provider; Orire uses Credentials and Google and sends application email through its own mail abstraction. Remove the now-unneeded optional peer from the lockfile and confirm a clean npm install does not restore it. Do not enable the Auth.js Nodemailer provider until its supported peer range has been independently reviewed.
- Preserve Resend selection and the existing SMTP configuration/defaults. Add explicit file and URL access restrictions in the SMTP transport. Add tests for Resend dispatch/error propagation and a real single-message delivery to an in-process loopback-only SMTP sink, with synthetic addresses and no external email.
- Pin the alias and corresponding type package. The current published typings support the SMTP methods used; the real transport test checks the upgraded package rather than relying solely on mocks.

## Remaining work (not waived)

The table below records the position at the end of batch 1. See [batch 2 development toolchain remediation](DEV_TOOLCHAIN_SECURITY_REMEDIATION.md) for the subsequent candidate audit and updated status.

| Area | Remaining audit findings | Action |
| --- | --- | --- |
| Prisma 6 CLI/config dependency chain | 4 high entries, including two underlying dependency advisories | Plan a dedicated Prisma 7 upgrade with matching client, schema/config and adapter compatibility; verify migration/rollback against disposable DB and full CI. Do not force a major version or misclassify the graph as clean. |
| Vitest 2 development toolchain | 3 critical and 3 moderate entries | Dedicated test-runner upgrade (registry recommends Vitest 5), align supported Node/type dependencies, retain all existing tests and evaluate the existing coach trial command. Run the entire unit and integration suite. Do not rely on absence from the production-only graph as a security waiver. |

No forced major upgrade or unsupported Auth.js peer override. These separate migrations are intentional to keep the urgent framework security update independently reviewable and reversible. This audit does not establish that any particular production runtime path was exploited. Detailed reachability and deployment findings should be kept in the access-controlled security record.

## Verification and release

- Fresh install and targeted mail tests; verify Next.js route types, ESLint, TypeScript, unit tests and the unchanged complete feature-branch + PR integration workflow.
- Retain Copilot visual regression artifact, compare with merged Batch 10. No intended user-visible UI changes.
- After owner merge, verify independent main CI on the exact new merge commit and rerun dependency audit. Inspect deployed version through the existing release process; no production settings or deployment actions authorized by this batch.
- Rollback is a normal revert of the PR, but returning to the previously vulnerable dependencies is not a security remediation. If rollback is necessary, keep the rollout restricted and immediately reassess the security exposure.

The wider [final acceptance gates](OCC_FINAL_ACCEPTANCE.md) and [release checklist](RELEASE_CHECKLIST.md) remain authoritative.
