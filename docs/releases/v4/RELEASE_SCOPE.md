# V4 release scope — proposed owner approval

Baseline: 681999f0a7a394d15d46ef74202e48dadbc138ca (2026-12-01). This document freezes the proposed acceptance scope; it does not certify readiness, close outstanding issues, change entitlements or authorize public rollout.

## Launch candidate

| Area | Acceptance scope | State |
|---|---|---|
| Entry, auth and account | Verified account, sign-in/out, signup, verification, recovery, V4 rollout and Classic fallback | Required; R4/R5 |
| Home | CV/JD context, next steps, application tracking and progress | Required; R5 |
| CV Studio | Import/parse, edit, template selection, preview, explicit save | Required; R5 |
| Simulate | Role comparison, estimated score, evidence and limitations | Required; #196 blocks misleading claims |
| Refine | Grounded changes, explicit approve/reject, preserve original and undo where supported | Required; R4/R5 |
| Version library | Account-owned versions, restore/delete, sharing privacy | Required; R3/R4/R5 |
| Export | PDF and Word, accurate templates, download meters | Required; R5 |
| Plan and billing | Pricing, subscribe/change/cancel/resume, payment updates, verified webhook and usage | Required; R4/R5 |
| Public pages | Landing, pricing, guides, templates, support, privacy and terms | Required; R4/R5 |
| Copilot and interview | Existing functionality only; independent OCC flag and evidence gates | Conditional, not approved for public activation |
| Standalone OCC and preview routes | Retire in R2; preserve integrated V4 dependencies and historical data | Not part of supported launch scope |

No new agent, autonomous application/email, live job discovery, new profession benchmark expansion, redesigned workspace, or unverified commercial claim is included. Existing preview routes are not public launch promises. If OCC remains disabled, UI must not advertise unavailable functionality as usable, and the owner must approve the reduced offering; verify V4 services and general Classic fallback still behave correctly. Standalone OCC is to be retired, not expanded.

## Entitlement baseline

Source: src/lib/plan/plan.ts; actual Stripe price IDs, currencies, intervals, checkout, marketing and API enforcement must be checked in R4/R5. Prices below are declared monthly USD amounts, not verified live billing.

| Capability | Free ($0) | Pro ($9) | Career ($19) |
|---|---|---|---|
| Refine | 3 lifetime | 30/month | No plan cap |
| Simulate | 1 lifetime | No plan cap | No plan cap |
| Download PDF/Word | 3 lifetime | No plan cap | No plan cap |
| Coach | 0 | 10/month | 40/month |
| Copilot reply | 5 lifetime | 30/month | No plan cap |
| Interview question | 0 | 15/month | No plan cap |
| Parallel assistants | 1 | 2 | 3 |
| Model tiers | Budget | Budget/mid | Budget/mid/premium |
| Templates | All | All | All |
| Cover letter, contextual bullet review, detailed grade | No | Yes | Yes |

No plan cap does not mean unlimited throughput; rate limits and applicable budgets remain. OCC flag is independent of V4. Shared Career advice/match/conversation services require Career entitlement plus OCC flag; general chat and interviews are metered by plan. Historical Career-only standalone OCC policy is superseded by the owner's V4-only direction. Integrated V4 retains its current plan policy; verify cross-plan enforcement.

## Open issue disposition (all 12 open issues at baseline)

| Issue | Disposition | Verification owner phase |
|---|---|---|
| #196 | Mandatory: disclose estimates, prohibit unsupported hiring statistics | R5/R12 |
| #236 | Superseded standalone product requirement; retire standalone OCC in R2, verify V4 entitlements in R4/R5 | R2/R4/R5 |
| #241 | Mandatory independent evaluation before OCC public activation or claims | R9 |
| #291 | Frozen eight-case pilot, 16 real assessments; no expansion until findings | R9 |
| #248 | Legacy umbrella; map to actual V4/Classic acceptance criteria; no automatic closure | R5 |
| #249 | Verify current composer/navigation/agent routing; redesign deferred unless essential defect | R5 |
| #250 | Ownership, deletion, consent and retention mandatory; new categorization/search deferred if absent | R3/R4/R5 |
| #251 | CV/JD context and real template integrity mandatory; additional rail redesign deferred if absent | R5 |
| #252 | Factuality, explicit approval, evidence and undo mandatory for offered features | R4/R5/R9 |
| #253 | Accessibility, responsive UI, privacy-safe observability and visual evidence mandatory | R5/R8 |
| #259 | Saved structured history consent, bounds, deletion and restore mandatory if enabled | R3/R4/R5 |
| #261 | Verify offered conversational UX; legacy redesign backlog not automatically required | R5 |

No issue is closed by this reconciliation. Confirm each acceptance criterion before closing or splitting an issue. Human review file is empty at baseline. The pilot is not a substitute for the broader existing #241 gate: any revised evidence threshold needs explicit owner approval and documented risk decision, not synthetic reviewer scores.

## Mandatory release acceptance

- No unresolved P0/P1 affecting released functionality; P2 requires documented acceptance or fix; P3 backlog.
- Green lint, typecheck, unit, production build and full browser regression for exact release candidate.
- Server-side role, ownership, verified identity, entitlement, quota and feature flag checks tested for direct access.
- Preview database isolation, migration/backup/restore verification and protected deployment checks.
- Production beta cohort verification and non-production emergency rollback drill.
- Data inventory, retention, deletion/export, consent, AI processor handling and safe logging reviewed.
- Score/AI output disclosures, human factuality evidence where required, real-provider synthetic smoke and AI cost limits.
- Responsive/a11y and billing acceptance across plans; no unsupported marketing promises.
- Owner signs scope, evidence and explicit activation decisions; no public flag changes in this PR.

## Version and release strategy

Keep independent PRs targeting protected main; do not introduce a divergent long-lived release branch without a documented need. Freeze feature additions; fixes only unless owner approves a scope change. Record candidate SHA, deployment ID, CI links and rollback target at R9. Propose semantic application version 4.0.0 and annotated v4.0.0 tag only at approved release, not now. Existing package version is 0.1.0; update metadata and lockfile together in a focused release PR.

## Approval

Owner direction confirmed after PR #372: focus exclusively on V4 and retire standalone OCC. Conditional integrated AI activation and evaluation gates remain mandatory. See [architecture inventory](ARCHITECTURE_INVENTORY.md). OCC remains an independently versioned internal career intelligence domain in the existing deployment, per [ADR 0003](../../adr/0003-occ-domain-boundary-and-versioning.md); only the standalone user experience and obsolete access policy are retired. No new public API or separate deployment is in launch scope. Engineering work may continue against this proposed scope; public activation remains NO-GO.

## Platform architecture

Owner-approved direction: strategic DDD and a modular monolith before formal public launch. See [ADR 0004](../../adr/0004-orire-domain-driven-modular-architecture.md) and [context map](DDD_CONTEXT_MAP.md). This is a structural migration, not expansion of public features or commercial entitlements.
