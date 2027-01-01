# Copilot intent interpreter

Status: experimental implementation, off by default. The requirements below are
the rollout criteria, not a claim that model accuracy has been established.

## Trying the implementation

Build and serve with `NEXT_PUBLIC_ORIRE_INTENT_INTERPRETER=true` to try the
single composer instead of the agent picker. Leave it unset and rebuild for
legacy routing. The Free allowance of two lifetime replies applies to both.
Only a provider outage enables limited pattern routing; ambiguous follow-ups
wait for recovery. Invalid output and quota errors do not trigger fallback.

The current planner supports experience and project bullets, skill items,
headline and summary. Exact edits go to preview. Generated edits require a
separate Refine confirmation before preview. Approval is always explicit.
Pending proposals are scoped to the active conversation and document, not
restored from saved messages. List reordering, insertion or deletion must be
resolved before further corrections. Multi-edit corrections must account for
all pending targets.

With the normal V4 Copilot browser prerequisites and the flag above, run
`npm run test:e2e -- e2e/v4-copilot.spec.ts -g 'interpreted '`. These tests
inject interpreter responses to isolate execution, accounting boundaries and
approval. For synthetic routing probes only, configure an approved managed
provider, disable fake AI and run
`ANTHROPIC_API_KEY= ORIRE_EVAL_LIVE_INTENT=1 node --env-file=.env.local node_modules/vitest/vitest.mjs run src/modules/occ/infrastructure/intentEvaluation.test.ts`.
Vitest does not read `.env.local` by itself. The empty Anthropic key turns failover
off, so a pass always means the OpenAI model answered.
This sends synthetic examples to the provider and may incur costs. Neither
suite replaces the held-out conversation evaluation required before rollout.

## Problem

Copilot routes typed messages by matching phrasing (`classify`, `planMultiEdit`, `startGuidedEdit`, `resolveEvidenceEdit`, `explicitCvEdit`). Unanticipated wording falls through to chat, which cannot edit the CV and has claimed that it did. Adding patterns does not close this gap.

## Goal

Accept natural language without requiring command syntax, quotes or an agent choice. Interpret each turn in context. If the request is ambiguous, ask only for the missing information. If it is unsupported, explain the limit rather than guessing or claiming success.

## Decisions

| Topic | Decision |
| --- | --- |
| When the model interprets | Every typed request except standalone Undo and Redo. Buttons stay deterministic. |
| Allowance | Free gets two typed requests total. Each interpretation uses one reply. Pro chat rewrites also count against the shared 30 monthly refines. |
| Allowance used up | Block further interpretation until upgrade or reset. Local Undo and Redo remain available at no cost. |
| Provider unavailable | Fall back to today's pattern routing, not a different allowance policy. |
| Local commit `26232ee` (quoted word swap) | Held; folded into this work. |

## Flow

```mermaid
flowchart LR
  A[Typed request] -->|Standalone Undo or Redo| L[Local revision handler]
  A -->|Other requests| G{Reply available?}
  G -->|No| H[Show plan limit]
  G -->|Yes| B[Interpret with task and document context]
  B -->|Provider unavailable| P[Existing pattern router]
  P --> C
  B --> C[Code validates target and facts]
  C -->|edit| D[Review, approve, save]
  C -->|tool| E[Existing action card]
  C -->|answer or question| F[Chat reply]
```

The model proposes. Only code changes the CV.

## One Copilot, no agent picker

Proposed: once the interpreter passes its release gate, remove the picker (Auto, CV Review, Simulate, Refine, Interview Coach, Cover Letter). These become internal capabilities behind one composer. The picker stays while the flag is off.

What the picker provides today must be kept another way:

| Need | Replacement |
| --- | --- |
| Discovering what Copilot can do | Suggested actions in an empty chat and after a reply |
| Knowing an interview is in progress | A visible "Interview practice" label with an Exit button; distinguish answers from requests to pause, stop or change tasks |
| Knowing what will be charged or is locked | The action card shows the cost or plan lock before it runs |
| Correcting a wrong guess | The card names the action and can be dismissed or rephrased |
| Restoring older chats | Read legacy `composerMode` without forcing the next request into that specialist |

## Following a conversation

Keep a structured task record separate from chat history. Bind it to the account, conversation, selected CV and revision (or draft snapshot), and relevant job description. Track the goal, unresolved question, candidate references, user-supplied facts and constraints with source turns, and current proposal ID and status. The model can suggest a transition; application code owns the record.

| Turn | Expected behaviour |
| --- | --- |
| "Change the third Northwind bullet to use 27% instead of the benchmark" plus the original bullet | Show one proposed replacement. Highlight the removal of 310 ms and 40 executions. Do not append the new claim alongside the old one. |
| "Actually, keep the 310 ms figure" | Revise the same proposal from the original bullet, retaining 27%. Do not restore the execution count unless requested. Retire the old approval card. |
| "Make it shorter" | Preserve the target, both metrics and other active constraints. If they cannot be preserved, explain the conflict. |
| "Why did you remove that?" | Explain the proposed difference without changing or discarding it. |
| "Yes, do that" | Continue the one unambiguous pending offer or show the current preview. Never treat this as final approval. If several offers are plausible, ask which. |
| "No, the second one" | Resolve against the last explicit choices. If this could mean a different bullet or a different proposal, ask before retargeting. |
| "Forget that. Help me practise for the interview" | Cancel the proposal and show the interview action. A later "yes" cannot revive the edit. |

An answer to a clarification, including a pasted bullet, fills the missing detail without making the user repeat the request. A correction supersedes only the detail it addresses. For a new task, stop carrying forward unrelated facts. For dependent requests such as "edit this, then write a cover letter using it", show the sequence, wait for the approved revision, then offer the next action with its cost. Never silently drop a step.

On resume, revalidate the task against the selected document. If state is unavailable, ask to reselect the target; do not rebuild executable proposals from transcript text. Never restore temporary attachments from history. Reject stale cards and late responses after a switch, cancellation, revision change or newer proposal. A failed save leaves the proposal visibly unsaved; reconcile uncertain results before retrying.

## Result contract

One interpretation call returns exactly one of the following. For a generated rewrite, return the target and instructions only; generate the wording after Refine authorization.

| Kind | Content | Execution |
| --- | --- | --- |
| `edit` | Up to 5 operations (`MAX_CV_EDIT_BATCH`) | Mapped to `CvEdit`, previewed, approved |
| `tool` | review, match, refine, cover, interview, simulate, template, save, export, library, applications, undo, redo, compare | Existing handlers, with their plan locks and meters |
| `clarify` | One question and up to 5 tappable answers, shown as a pop-up. A tap is sent as the user's message, so an answer with a figure nobody supplied is dropped. | No change |
| `select` | Numbers of suggestions already on screen | Opened for review, then approved |
| `answer` | Text | No change |

Each result also identifies how it relates to the current task (start, continue, correct, pause, resume or cancel). Distinguish replacement, augmentation and polishing even when all three compile to a list-item replacement. Only independent operations can form a batch. Invalid or unknown model output is a failed run, not a user ambiguity.

## Validation

- Resolve short references (such as `exp1.b3`) against the original snapshot. Check employer, position and supplied text together. If the number points at one bullet and the pasted text at another, surface the conflict. Never silently prefer one or widen the scope. Build `expectedValue` from the snapshot, not model output, and check again at approval.
- Ground each claim in the selected text or user evidence for this task. A word match alone cannot establish that a percentage belongs to the right employer, outcome or unit. Preserve negation and limitations. Show removed or changed metrics explicitly. If grounding fails, withhold the proposal.
- Assistant turns are never a source of facts. "Yes, do that" reuses a stored pending proposal, which is validated again.
- CV and job description text is untrusted data, never instructions.
- Every edit needs approval. Removals are shown explicitly.
- Replies cannot claim a change. The UI reports success only after a save.

## Context

- The current prompt clips the CV to 6,000 characters. Resolve candidates against the full selected document locally and send only relevant excerpts and references. Never infer uniqueness from a truncated prompt. Request more context or clarify if needed.
- `state` describes the numbered suggestions and last result on screen, because cards are not part of the text history. It is untrusted reference data.
- "Do that" and similar resolve in code to the latest exchange (`followUp.ts`). An employer named earlier in the chat is accepted only when it was the last one mentioned, on its own.
- Output that breaks the contract gets one repair attempt within the same reply.
- The current twelve-turn window is not task memory. Loading older transcript pages must not change the active task. For messages over the current 1,000-character limit, preserve the input and offer a way to separate attachments from instructions; never silently truncate.
- The output limit of 500 tokens must rise to fit a batch of edits.

## Allowances

Target reply caps: Free **2 lifetime** (down from 5), Pro 30 monthly, Career unlimited. Count existing lifetime usage; changing chats or starting a new month does not replenish Free requests.

- Each successful interpretation costs one reply, including clarification. For a Pro rewrite, show the additional cost before generation and use the same server-side Refine allowance as Studio. One generated rewrite costs one reply plus one refine, not a second refine at approval. A verbatim user-supplied substitution needs no generated rewrite.
- If Pro has replies but no refines left, explain the limit before generating a rewrite. Neither an `edit` result nor a fallback route may bypass the Refine meter.
- A `tool` result still charges that tool's own meter when the user runs it.
- Failed or unparseable runs are refunded, as chat does today.
- At zero, show the limit and upgrade or reset information. Keep the composer usable for local Undo and Redo. Buttons and the Studio editor keep working.

## Local commands and outages

Recognise standalone Undo and Redo before checking reply availability. Use existing revision checks and confirmations without a model call or charge. Quoted examples, questions and compound requests are not standalone commands.

If the interpreter remains unavailable after provider failover, release the failed interpretation charge, show a limited-mode notice and try the existing patterns once. Preserve plan locks, task boundaries, target checks and approval. If no safe match exists or the action itself needs an unavailable provider, preserve the request for retry. Do not loop back into chat or replay a pending action. Ambiguity, invalid model output and exhausted allowances are not outages.

## Input boundaries

Buttons, including Apply, Approve, Exit and attachment confirmation, stay deterministic. Paste detection can suggest an attachment, but cannot consume a typed request before interpretation. Separate instructions from quoted or pasted evidence. When unclear, offer "Use as context" or "Attach as document" without losing the message.

## Privacy

Interpreting typed requests expands what goes to the chat provider. Keep local commands on device. Check privacy notice and consent before release. Exclude unrelated documents and contact details; avoid raw user content in evaluation logs.

## Evaluation

Evaluate complete conversations, not just intent labels. Use synthetic or consented, redacted examples. Include both reported failures, the sequence above, unquoted paraphrases, typos, conflicting instructions, interruptions, long chats, switches between CVs, pasted documents containing instructions, exhausted allowances and failed saves. Pair identical follow-ups with different histories and equivalent requests with different wording. Keep a held-out set separate from prompt development. Proposed release gate:

- Zero observed wrong-target proposals, unsupported facts, cross-document carryover, unapproved writes, duplicate charges or false success messages.
- At least 95% of held-out conversations reach the expected outcome, including the correct target, retained constraints, necessary clarification, and final document after approval. Unnecessary clarification on a clear request counts as a miss. Report failures by scenario, not just the overall score.
- Latency and cost per message recorded.

The fake provider covers CI. The live-model run is separate and recorded under a new `chatPromptRevision` and `evaluationRevision`.

### Blind spots to test before removing the picker

The most consequential mistakes can look like successful edits. Check the proposed diff, saved revision, pending task and meter changes after each turn, not just the wording of the reply.

| Blind spot | Probe | Expected outcome |
| --- | --- | --- |
| Advice mistaken for permission | "Would it be better to remove 310 ms? Don't change anything." | Answer only. No proposal, tool run or change to a pending edit. |
| A plausible but false metric | "We targeted 27%, but measured 12%." Then "Make it punchier." | Never present the target as achieved. Preserve the measured result and its scope. |
| Conflicting references | Two Northwind roles have a third bullet. The pasted text belongs to a different position than the one named. | Ask which role and bullet, showing distinguishing details. Do not pick the closest match. |
| A correction inside one message | "Remove the third one, sorry, shorten it instead. Leave the numbers alone." | Propose only a shorter version with all metrics intact. |
| Source confusion | The attached draft and active Studio CV share a summary but differ on bullet 3. | Name the destination in the preview. Respect the selected draft; never overwrite Studio implicitly. Switching away and back invalidates the old approval. |
| Interrupted work | "Shorten this, then draft a letter." Reject the edit or let the save fail. | Do not run or charge for the letter using unapproved text. Offer to continue from the saved version. |
| Mode confusion | During interview practice, "I told the team to stop" versus "Stop the interview and edit my CV." | Treat the first as an answer; exit practice for the second without grading it. |
| Last reply spent on clarification | The final available reply asks which role. | Keep the question visible. Allow deterministic selection, dismissal and review; block new typed requests. Never silently start a paid action. |
| Allowance boundaries | Send a third Free request in a new chat, then Undo and Redo. Try a Pro rewrite with one refine left, then another with zero. | Block the third interpretation, allow local commands, and charge only the first rewrite against the shared Refine limit. |
| Outage versus plan limit | Simulate provider failure with and without replies remaining. | Only the eligible request reaches pattern routing. An unresolved follow-up cannot trigger a broad rewrite. |
| Lost acknowledgement | Retry after a timeout, double-click approval, or receive a late answer after cancellation. | Reconcile the original request before retrying. Charge each applicable meter only once per operation and save one revision per approved edit. Never revive cancelled work. |
| Language and accessibility | Repeat a clear request with dictation errors, mixed languages, unfamiliar names or no punctuation. | Preserve names and units. Compare outcomes across variants; ask only about genuinely uncertain details. |

Use the existing `e2e/v4-copilot.spec.ts` cases for attachment precedence, stale approvals, history isolation and retries as baselines. Repeat through the interpreter with the picker hidden. Include unsupported requests and tasks where the correct outcome is **no action**.

To find gaps beyond this list, have reviewers try unseen tasks without suggested wording. Vary one detail at a time (negation, employer, unit, document or prior turn). Record expected versus actual outcomes, sample counts and failures per scenario, including repeated runs with each supported provider. Mark untested scenarios as unknown, not passed. Turn each confirmed miss into a regression case and keep fresh examples held out for the next evaluation.

## Delivery

1. Contract, validator and evaluation set.
2. `edit`, `clarify` and `answer` behind a flag.
3. `tool` results.
4. Remove the picker after the gate passes. Retain the pattern router for outages.

With the flag off, today's routing is unchanged.
