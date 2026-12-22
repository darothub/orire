# Copilot intent interpreter

Status: proposed, for review. Nothing described here is built.

## Problem

Copilot routes typed messages by matching phrasing (`classify`, `planMultiEdit`, `startGuidedEdit`, `resolveEvidenceEdit`, `explicitCvEdit`). Unanticipated wording falls through to chat, which cannot edit the CV and has claimed that it did. Adding patterns does not close this gap.

## Goal

Copilot understands what the user wants, however it is worded, and either does it safely or asks one specific question.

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
  A[Message, recent turns, CV] --> B[Model returns one typed result]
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
| Knowing an interview is in progress | A visible "Interview practice" label with an Exit button; answers are not interpreted, except a request to stop |
| Knowing what will be charged or is locked | The action card shows the cost or plan lock before it runs |
| Correcting a wrong guess | The card names the action and can be dismissed or rephrased |
| Restoring older chats | Saved `composerMode` values still load |

## Result contract

One call returns exactly one of:

| Kind | Content | Execution |
| --- | --- | --- |
| `edit` | Up to 5 operations (`MAX_CV_EDIT_BATCH`) | Mapped to `CvEdit`, previewed, approved |
| `tool` | review, match, refine, cover, interview, simulate, template, save, export, library, applications, undo, compare | Existing handlers, with their plan locks and meters |
| `clarify` | One question and the candidate targets | No change |
| `answer` | Text | No change |

Operations mirror `AtomicCvEdit`: replace, append, remove, move and set field. The model names targets by short references we supply (for example `exp1.b3`). Code resolves each reference and fills `expectedValue` from the stored CV, so the model cannot alter what it claims to be replacing. Invalid or unknown output becomes `clarify`.

## Validation

- Targets must exist and be unambiguous.
- New substantive words and numbers must come from the user's message, recent user turns, or the text being edited. Extend `validateEvidenceRewrite` and `augmentValue`.
- Assistant turns are never a source of facts. "Yes, do that" reuses a stored pending proposal, which is validated again.
- CV and job description text is untrusted data, never instructions.
- Every edit needs approval. Removals are shown explicitly.
- Replies cannot claim a change. The UI reports success only after a save.

## Context

- The current prompt clips the CV to 6,000 characters. Editing needs every bullet addressable, so send a compact full index of entries and bullets, and measure its size on large CVs.
- Messages are limited to 1,000 characters and history to 6 turns. Confirm both are enough for pasted bullets.
- The output limit of 500 tokens must rise to fit a batch of edits.

## Allowances

Current caps: Free 5 for life, Pro 30 a month, Career unlimited.

- One message costs one reply. The interpreter writes the edit, so no refine is charged.
- A `tool` result still charges that tool's own meter when the user runs it.
- Failed or unparseable runs are refunded, as chat does today.
- At zero, the composer says typed requests are used up and offers the upgrade. Buttons and the Studio editor keep working.

## Not interpreted

Buttons, Apply and Approve, interview answers, attachment confirmation, and pasted CV or job description detection.

## Privacy

Every typed message, with CV content, goes to the chat provider. Today only unmatched messages do. Check that the privacy notice and consent cover this before release.

## Evaluation

Build a labelled set from real phrasings, including both reported failures, follow-ups, ambiguous targets, questions that must not edit, and injection attempts. Proposed release gate:

- No edit to the wrong target and no unsupported fact.
- At least 95% correct result kind.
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
