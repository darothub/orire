# R2.5.1 OCC regression transition

V4 Copilot at `/app/copilot` mounts `Occ4Workspace`. Studio Interview at
`/app/studio/interview` uses a separate flow and shares the interview API
client. The standalone OCC suites remain CI coverage while their routes
exist. Review the dispositions below before deleting any standalone coverage.

| Standalone coverage (spec names under `e2e/`) | V4 evidence and retirement disposition |
| --- | --- |
| `occ.spec.ts` — switch, plan, allowlist, identity and anonymous authorization | `v4-rollout` covers off/beta/public entry, stale identity and Classic Career compatibility. `v4-occ-resources` checks direct anonymous/unverified denial. Replace compatibility assertions and add strict direct API authorization across modes and plans in R2.5.2. |
| `occ.spec.ts` — transcript save, reopen, deletion, isolation and private context | `v4-copilot` verifies real save, reload and owner deletion with a mocked reply. `v4-occ-resources` verifies foreign read/overwrite/delete denial and strips foreign CV references. V4 chat uses its own autosave controls. Verify pre-existing data and isolation during rapid saved-chat switching before removing legacy transcript UI coverage. |
| `occ.spec.ts` — structured coaching consent, private payloads and restoration | `v4-occ-resources` exercises consent, payload validation, owner retrieval, foreign mutation denial and independent deletion. V4 transcript reload does not demonstrate structured snapshot rendering or consent controls. Keep the API and resolve historical snapshot access in R2.5.4. |
| `occ.spec.ts` — versioned CV save, conflict and undo | `v4-occ-resources` verifies private inactive copy, template and source preservation, safe undo, ownership, stale source and active/edited undo conflicts. Review whether any historical version action still depends on standalone UI before removing its spec. |
| Application records | `v4-occ-resources` covers owned create/list/delete and rejects foreign updates/deletion. This is API evidence for the retained data path. |
| `occ.spec.ts`, `occ3`, `occ3-preview`, `occ3-coach`, `occ3-contextual-next-actions` — explicit review, CV/JD requirements, coaching and handoff | V4 uses explicit actions and contextual suggestions. `v4-copilot` checks a free-text reply and suggested action. Review routing, required inputs and no-call-on-selection still need V4 assertions if carried forward. Standalone agent prompts and exact timeline layout can retire with that UI. |
| `occ.spec.ts`, `occ3-routing-integrity`, `occ3-context-continuity` — document context, follow-up routing and Career Memory | V4 holds draft/CV/JD per chat, sends chat history, and starts a clean chat. `v4-copilot` checks reset and exact Interview feedback payload on retry. Add V4 multi-turn CV/JD context assertions before dropping equivalent legacy coverage. Career Memory is a separate profile-data disposition in R2.5.4. |
| `occ.spec.ts`, `occ3-parse-isolation` — uploads, invalid input and late parse | V4 accepts PDF/DOCX/TXT, shares the parse endpoint for PDF/DOCX, and locks conversation switching during upload. Keep legacy invalid-file and parse-isolation checks until equivalent V4 upload coverage exists. |
| `occ.spec.ts`, `occ3-improve`, `occ3-grounding-trust`, `occ3-response-navigation` — grounded quotes, guarded edits, preview and inline results | V4 exposes its own draft, review and feedback cards. Keep server-side grounding and version patch tests. V4 rendering of supported versus unsupported claims, approval before editing, and preview keyboard behavior need direct coverage. Standalone expand/collapse controls can retire with those cards. |
| `occ.spec.ts`, `occ3-interview`, `occ3-feedback-retry` — interview preconditions, question/answer and recovery | `v4-copilot` exercises Studio Interview with a job description, a disabled submit for an empty answer, a transient feedback failure, and a successful retry with identical context. `src/lib/v4/interview.test.ts` checks request shaping. This covers Studio Interview. Keep the legacy checks until corresponding in-chat flows are verified or retired. |
| `occ3-request-isolation`, `occ3-stop-response`, `occ3-reliability-regressions`, `occ3-state-recovery`, `occ3-guidance-retry` — interruption, stale results, reset and retry | V4 locks conversation changes during requests. `v4-copilot` verifies that a pending reply stays in the originating chat and a new chat starts clean. Studio Interview retry preserves the answer. Standalone Stop and exact Review/Coach resend controls have no demonstrated V4 equivalent. Keep coverage until those controls retire, and verify retained V4 recovery paths before cleanup. |
| `occ3-progress-feedback`, `occ3-request-timer`, `occ3-performance-baseline` — busy timing and responsiveness | V4 exposes busy state and disables sending during a reply. The standalone elapsed timer and visual baseline are specific to that UI. Capture V4 responsiveness evidence when retiring standalone navigation in R2.5.3/R2.5.5. |
| `occ.spec.ts`, `occ3-bubbles`, `occ3-fluid`, `occ3-composer-motion`, `occ3-conversation-animations`, `occ3-mobile-keyboard` — mobile layout, dialogs, focus and reduced motion | `v4-copilot` checks desktop navigation and mobile keyboard submission, chat reset and overflow. Keep standalone focus and reduced-motion checks while the UI exists. Verify the corresponding V4 menus, drawers and focus restoration before final retirement sign-off. Standalone animation styles and screen positions can retire with those components. |

Current coverage separates the real authorization and persistence checks
from browser tests that mock AI responses. The next retirement phases own
strict authorization, navigation removal, historical data access and final
replacement of remaining regression coverage. R4/R5 still own plan and
allowance enforcement across the release cohort.

## Verification

The local run on 2026-12-02 mirrored the required `.github/workflows/ci.yml`
tiers, using Node 24, a production build and migrated disposable PostgreSQL.

| Check | Local result |
| --- | --- |
| Lint, Next type generation, TypeScript and production build | Passed. Lint reported the existing custom-font warning in `src/app/layout.tsx`. |
| Architecture boundaries, pinned legacy comparison and checker tests | Passed, including 17 checker tests. |
| Unit and configuration suites | 866 unit and 7 configuration tests passed. |
| Focused standalone OCC | 61 passed. The disabled-switch case runs in the full tier. |
| V4 rollout | 4 passed per mode (off, beta and public). |
| Public V4 Copilot and retained resources | 16 passed. |
| Full Playwright with default flags | 187 passed, 158 skipped by suite gates. |

Keep the focused standalone and public V4 tiers so feature flags in the
default full run do not skip their coverage.

An additional run enabled the 36 OCC3 cases outside the focused CI tier.
The same 18 cases failed on the pre-change and final application builds.
Many alert assertions also match the Next.js route announcer. Other failures
include duplicate coaching controls, a 32 px standalone composer control
where the spec expects 40 px, and coaching or Career Memory assertions.
These cases remain recorded against their matrix rows and require a V4
replacement or a retirement disposition.
