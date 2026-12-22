# Copilot intent interpreter

Status: proposed, for review. Nothing described here is built.

## Problem

Copilot routes typed messages by matching phrasing (`classify`, `planMultiEdit`, `startGuidedEdit`, `resolveEvidenceEdit`, `explicitCvEdit`). Unanticipated wording falls through to chat, which cannot edit the CV and has claimed that it did. Adding patterns does not close this gap.

## Goal

Accept natural language without requiring command syntax, quotes or an agent choice. Interpret each turn in context. If the request is ambiguous, ask only for the missing information. If it is unsupported, explain the limit rather than guessing or claiming success.

## Decisions

| Topic | Decision |
| --- | --- |
| When the model interprets | Every typed message. Buttons stay deterministic. |
| Allowance | Each interpreted message uses one Copilot reply. |
| Allowance used up | Typed requests are blocked until upgrade or reset. |
| Local commit `26232ee` (quoted word swap) | Held; folded into this work. |

## Flow

```mermaid
flowchart LR
  A[Message, task state, recent turns, document references] --> B[Model returns one typed result]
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
| "Change the third Mastercard bullet to use 32% instead of the benchmark" plus the original bullet | Show one proposed replacement. Highlight the removal of 225 ms and 50 executions. Do not append the new claim alongside the old one. |
| "Actually, keep the 225 ms figure" | Revise the same proposal from the original bullet, retaining 32%. Do not restore the execution count unless requested. Retire the old approval card. |
| "Make it shorter" | Preserve the target, both metrics and other active constraints. If they cannot be preserved, explain the conflict. |
| "Why did you remove that?" | Explain the proposed difference without changing or discarding it. |
| "Yes, do that" | Continue the one unambiguous pending offer or show the current preview. Never treat this as final approval. If several offers are plausible, ask which. |
| "No, the second one" | Resolve against the last explicit choices. If this could mean a different bullet or a different proposal, ask before retargeting. |
| "Forget that. Help me practise for the interview" | Cancel the proposal and show the interview action. A later "yes" cannot revive the edit. |

An answer to a clarification, including a pasted bullet, fills the missing detail without making the user repeat the request. A correction supersedes only the detail it addresses. For a new task, stop carrying forward unrelated facts. For dependent requests such as "edit this, then write a cover letter using it", show the sequence, wait for the approved revision, then offer the next action with its cost. Never silently drop a step.

On resume, revalidate the task against the selected document. If state is unavailable, ask to reselect the target; do not rebuild executable proposals from transcript text. Never restore temporary attachments from history. Reject stale cards and late responses after a switch, cancellation, revision change or newer proposal. A failed save leaves the proposal visibly unsaved; reconcile uncertain results before retrying.

## Result contract

One call returns exactly one of:

| Kind | Content | Execution |
| --- | --- | --- |
| `edit` | Up to 5 operations (`MAX_CV_EDIT_BATCH`) | Mapped to `CvEdit`, previewed, approved |
| `tool` | review, match, refine, cover, interview, simulate, template, save, export, library, applications, undo, redo, compare | Existing handlers, with their plan locks and meters |
| `clarify` | One question and the candidate targets | No change |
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
- The current six-turn window is not task memory. Loading older transcript pages must not change the active task. For messages over the current 1,000-character limit, preserve the input and offer a way to separate attachments from instructions; never silently truncate.
- The output limit of 500 tokens must rise to fit a batch of edits.

## Allowances

Current caps: Free 5 for life, Pro 30 a month, Career unlimited.

- One message costs one reply. The interpreter writes the edit, so no refine is charged.
- A `tool` result still charges that tool's own meter when the user runs it.
- Failed or unparseable runs are refunded, as chat does today.
- At zero, the composer says typed requests are used up and offers the upgrade. Buttons and the Studio editor keep working.

## Input boundaries

Buttons, including Apply, Approve, Exit and attachment confirmation, stay deterministic. Paste detection can suggest an attachment, but cannot consume a typed request before interpretation. Separate instructions from quoted or pasted evidence. When unclear, offer "Use as context" or "Attach as document" without losing the message.

## Privacy

Interpreting every typed message expands what goes to the chat provider. Check privacy notice and consent before release. Exclude unrelated documents and contact details; avoid raw user content in evaluation logs.

## Evaluation

Evaluate complete conversations, not just intent labels. Use synthetic or consented, redacted examples. Include both reported failures, the sequence above, unquoted paraphrases, typos, conflicting instructions, interruptions, long chats, switches between CVs, pasted documents containing instructions, exhausted allowances and failed saves. Pair identical follow-ups with different histories and equivalent requests with different wording. Keep a held-out set separate from prompt development. Proposed release gate:

- Zero observed wrong-target proposals, unsupported facts, cross-document carryover, unapproved writes, duplicate charges or false success messages.
- At least 95% of held-out conversations reach the expected outcome, including the correct target, retained constraints, necessary clarification, and final document after approval. Unnecessary clarification on a clear request counts as a miss. Report failures by scenario, not just the overall score.
- Latency and cost per message recorded.

The fake provider covers CI. The live-model run is separate and recorded under a new `chatPromptRevision` and `evaluationRevision`.

## Delivery

1. Contract, validator and evaluation set.
2. `edit`, `clarify` and `answer` behind a flag.
3. `tool` results.
4. Remove the replaced patterns after the gate passes.

With the flag off, today's routing is unchanged.

## Open questions

1. A Free user gets five typed requests in total. Is that intended?
2. Rewrites made through chat would not count against Pro's 30 monthly refines. Is that acceptable?
3. Should Undo and Redo stay recognised locally, so they never cost a reply?
4. If the provider is down, should typed requests fail, or use today's patterns?
