# Copilot Batch 9 — agent and attachment contract

All modes share the active conversation attachments. Selection alone never runs a task. The composer routes explicit instructions to the selected specialist; Auto classifies explicit requests or asks the conversational endpoint. Attachment collection waits for the required document(s) and preserves the submitted brief; switching mode or cancelling a pending request does not execute it.

| Mode | Required attachment(s) | Browser regression |
| --- | --- | --- |
| Auto | Neither; optional CV/JD | Multi-turn context, independent chats, edited CV/undo boundary, restored history |
| CV Review | CV; JD optional | Explicit specialist, CV alone, role-specific review, removal and fresh follow-up |
| Simulate | CV and JD | Custom interpretation with deterministic coverage, Studio handoff consent |
| Refine | CV; JD optional | General and targeted refinement, scoped changes, approval, stale proposal refusal |
| Interview Coach | Neither; optional CV/JD | General and targeted questions, validated answers, exact feedback retry, typed continuation, stale steps |
| Cover Letter | CV and JD | Job-first/CV-first collection, cancelled requests, default/custom instructions and follow-ups |

## Boundaries fixed
- When a request needs a CV, choose the active Studio CV, a new upload or a separate chat draft. Linked CV edits, including proposed rewrites, require approval. A changed Studio document or screen invalidates an outstanding write. Uploads remain separate until a confirmed Studio handoff.
- The panel identifies Edit, Simulate, Refine and Interview. In Auto, try “Read my summary”, “Set my headline to Product Designer” or “Show the job description”. Confirming a non-temporary job attachment updates Studio's local context; saving it to the workspace account is still a separate action. Reopening another conversation preserves that conversation's own role.
- Applying, editing or undoing CV content advances the absolute AI-history boundary; prior messages remain visible. Review approvals retain their existing safe sequential-change rules, while content-specific advice, interview steps and Studio handoff cards become stale. A live sequence counter prevents old cards using a captured message count.
- Interview answers must meet the existing API length contract (20–4000 characters). Feedback accepts an explicit next-question command in addition to the card action. A previous feedback card cannot request an already-advanced step. Document changes reset interview practice; selecting a different mode pauses it without spending a credit.
- Opening Studio with a different CV requires confirmation even when the name, summary and number of jobs match. Transferring a temporary job description into Studio's persisted device settings requires explicit authorization. A changed document or retention setting invalidates the old handoff. No new browser storage is introduced.
- Explicit non-attachment tools supersede waiting requests, except choosing from the saved CV library to fulfil a missing CV.

No schema, provider, metering, production configuration or validation-policy change. Browser scenarios use controlled AI responses; they verify request/response routing and UI behaviour, not live model quality. Manual provider evaluation and final production-readiness checks remain for Batch 10. Roll back the workspace/task helpers together.
