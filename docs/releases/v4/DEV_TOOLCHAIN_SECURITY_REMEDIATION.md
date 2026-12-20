# Release security remediation — batch 2 (development toolchain)

Reviewed 2026-12-20 against `0d12f31cc33f8fb6dac2c7b3cde853d53f368bd8` (batch 1 merged). This batch targets the remaining critical and moderate findings in Vitest and its development dependencies without changing application runtime, coverage, or the validation policy.

## Audit evidence

Fresh npm registry audit of the baseline and candidate lockfiles. Counts refer to affected dependency entries (including propagated findings), not distinct advisories or verified exploitable application paths.

| Scope | Critical before → after | High before → after | Moderate before → after | Total before → after |
| --- | ---: | ---: | ---: | ---: |
| Complete dependency graph | 3 → 0 | 4 → 4 | 3 → 0 | 10 → 4 |
| Production dependency graph | 0 → 0 | 4 → 4 | 0 → 0 | 4 → 4 |

Commands: `npm audit --json` and `npm audit --omit=dev --json`. A clean install was verified without force, peer overrides, or advisory exclusions. The old vite-node and tinypool packages are absent from the resolved lockfile. New development dependencies are also part of the complete audit; no findings were removed by hiding packages.

## Changes and compatibility

- Vitest 2.1.9 → 5.1.2, Vite 8.4.4 pinned as its explicit peer dependency; Node type definitions aligned to the Node 24 CI runtime (24.19.5 resolved). See the [official Vitest migration guide](https://main.vitest.dev/guide/migration/).
- The existing `vitest.config.ts`, test file inclusion, isolation, default test behavior and CI workflow remain intact; all 1,005 prior tests remain executable. Vitest 5 enables mock-call cleanup by default, and the complete suite passes with that default. The Vite configuration-loader future-compatibility warning is visible, not suppressed; the existing configuration works under the pinned version.
- Replace the coach trial's implicit `npx vite-node` invocation with the explicit, locally locked tsx runner (`npm run coach:trial -- [--answers] [prefix…]`). The underlying trial and its provider routing are unchanged. Add `--help` / `-h` and a subprocess smoke test for TypeScript alias resolution and usage output before credential loading or model calls. This only tests the command entry point; no live provider call, data processing, or AI output quality claim.

## Validation

- Local clean install, route typegen, TypeScript, lint, and all 1,006 Vitest unit tests (161 files) plus 7 config-consistency tests passed. The six-test synthetic interview benchmark and coach help command also passed. Local Node 22.13 is supported by the upgraded runner; authoritative CI uses Node 24.
- Retain the existing full feature-branch + PR integration workflow and independent main validation. No changes to test selection, skip counts, retry policy, build steps, schema, runtime credentials or application logic. No intended UI changes; retain the normal Copilot screenshot artifact.

## Remaining gate

Four high severity findings remain in the Prisma 6 CLI/config dependency chain, in both full and production-only audit output. These are tracked for batch 3 (Prisma 7 migration, generated client, configuration and driver-adapter compatibility, disposable database and migration/rollback validation). Do not use blanket forced upgrades or declare the application security-cleared on audit counts alone. Production activation and all other operational gates in [final acceptance](OCC_FINAL_ACCEPTANCE.md) remain pending. No production settings or live services were changed.

See [batch 1](DEPENDENCY_SECURITY_REMEDIATION.md) for the prior production dependency remediation.

See [batch 3](PRISMA7_SECURITY_REMEDIATION.md) for the Prisma upgrade and updated audit evidence.
