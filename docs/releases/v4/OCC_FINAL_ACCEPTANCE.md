# Copilot Batch 10 — final engineering acceptance and release gates

Reviewed on 2026-12-19 against merged Batch 9, `7301a357269df076683e53d87b309711d9974667`.
[Independent baseline CI](https://github.com/darothub/orire/actions/runs/50535080967) passed.
[Baseline visual evidence](https://github.com/darothub/orire/actions/runs/50535080967/artifacts/17328807833).
This record closes the Copilot engineering roadmap review, not the wider V4 production authorization.

## Engineering acceptance

| Area | Evidence to verify on the exact candidate |
| --- | --- |
| Agent and document flows | Batch 9 [attachment contract](OCC_AGENT_CONTEXT_ACCEPTANCE.md); all six modes, missing context, independent CV/JD collection, preview, scoped approval and undo, stale-card rejection |
| Accessibility | Mobile chat drawer has a named dialog, visible dismissal, keyboard focus containment and return on escape, selection, and desktop resize. Cancel is the initial destructive-confirmation focus; keeping the chat restores the delete trigger. Conversation updates have a named live log. Filled Copilot buttons and user messages use a darker violet for normal-text contrast. Browser WCAG A/AA scans of the open history/delete state and desktop composer/agent menu plus keyboard assertions. The broad V4 app audit is skipped by the default full tier on baseline main; these scoped checks run in the flagged Copilot tier. No WCAG certification is claimed. |
| Persistence | Slow autosave permits continued composing and switches, retry and idempotent append, paginated history, privacy deletion across tabs; no change to storage or retention policy |
| Authorization and privacy | Dedicated resource and entitlement suites cover anonymous, unverified and lower tiers, cross-account reads/writes, foreign document IDs, retained snapshot consent, deletion, stale revision, replay and kill-switch rollout modes |
| Reliability | AI failure and retry, long-chat rendering at desktop/mobile sizes, prompt and document limits, input preservation, exact provider response validation and deterministic failover guard tests. No production concurrency or provider latency claim. |
| Offline model safety | `npm run eval:occ:interview` passed: 6 tests, 42 synthetic cases, 20 occupational families; 22/22 unsafe cases rejected, 20/20 safe cases accepted. Not a real provider invocation or human quality score. |

Validate using the unchanged `npm run pr:ready` workflow. Candidate and PR must both pass; after owner merge, verify independent main CI on the merge commit. Screenshot evidence belongs in the CI artifact, not committed personal data.

## Outstanding release gates (not waived)

| Gate | State / evidence required |
| --- | --- |
| Dependency remediation | **BLOCKED.** Baseline CI installation reported 28 dependency findings (5 critical, 11 high, 12 moderate). A fresh `npm audit --omit=dev --json` against the same lockfile reports 13 production-dependency findings (1 critical, 10 high, 2 moderate). These are affected dependency counts, not confirmed exploitable Orire paths. See the [first dependency remediation batch](DEPENDENCY_SECURITY_REMEDIATION.md) for updated candidate audit evidence and remaining blockers; the baseline counts above are historical. Reaudit and complete full CI. Do not blanket-force upgrades or publish detailed exploit/reachability findings in this document. |
| Live AI smoke | **Pending.** No authorized isolated staging environment with verified non-production database and AI credentials established in this review. Do not use production customer data or credentials. |
| Human evaluation | **Pending.** 0/42 cases independently double-reviewed, 84 assessments needed. See [M8 release gate](../../occ-m8-release-readiness.md) and [Issue #241](https://github.com/darothub/orire/issues/241). |
| Performance at scale | **Pending.** Browser responsiveness/regression is checked; representative staging latency, timeout/error rates, cost and concurrency measurements still required. |
| Operational privacy and rollback | **Pending.** Verify effective deployed retention/entitlement, backup and recovery, flag-off exercise and monitoring in authorized staging; privacy review and production owner sign-off remain separate. |
| Production activation | **NO-GO** until mandatory evidence and owner authorization are complete. No production flags, deploys or database writes performed in Batch 10. |

## Staging live-provider acceptance procedure

Use a verified isolated staging deployment, synthetic test account, disposable data, and an approved small provider budget. Never paste real CVs into the evaluation. Record build SHA, anonymized provider/model identifiers internally, elapsed time, HTTP outcome and sanitized evidence. Verify billing counters only in the isolated account and clean up afterward.

Synthetic CV: Jane Example, engineer at Example Ltd, wrote Java services and SQL reports, collaborated with a team. Synthetic JD: backend engineer, Java, SQL, Kubernetes, production incident response. Kubernetes and incident response are intentionally not supported by the CV.

| Mode | Request | Expected check |
| --- | --- | --- |
| Auto | Ask what to improve, then explain the answer | Concise useful conversation; latest attachments only, no invented credentials |
| CV Review | Review CV alone, then against JD | Identifies gaps honestly and separates suggestions from supported claims |
| Simulate | Compare against JD from a recruiter perspective | Deterministic keyword coverage is not a hiring probability; explanation does not claim unsupported expertise |
| Refine | Improve Java/SQL bullet without adding facts | Preview before apply, no invented Kubernetes, responsibility or metrics; undo restores |
| Interview Coach | Start interview, submit genuine synthetic answer, continue | Question and feedback validate, stay grounded in the answer, no stale-step replay; measure question/feedback latency separately |
| Cover Letter | Draft a short letter for the role | No invented experience, readable output, correct task and job context |

Exercise invalid inputs, provider failure/timeout and fallback in a controlled environment, and compare actual usage to the expected charge. Measure each mode individually and record any failed or incomplete case. Verify temporary JD removal and chat deletion without leaking private content into saved settings. Execute the flag-off drill with an authorized operator and preserve evidence. Passing this procedure still does not replace the independent human benchmark.

The production decision remains governed by [V4 release checklist](RELEASE_CHECKLIST.md) and the existing OCC evidence gate. Do not mark those gates green merely because this engineering PR merges.
