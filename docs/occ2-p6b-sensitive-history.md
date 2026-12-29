# OCC 2.0 P6B — opt-in coaching result history

**Scope**: structured coaching results only. This branch is stacked on P7D (#267); merge P7D first, then retarget/rebase P6B on `main`. It does not enable public access.

## Explicit user consent
Saving an ordinary OCC conversation remains a separate, transcript-only action. The user must **affirmatively check** an explicit consent control and click **Save coaching results** for sensitive structured results to be persisted. No prechecked boxes, automatic saving on provider completion, or background persistence.

Users are told that coaching results include **small quoted CV excerpts**, candidate interview answers, and AI suggestions even though full CV/JD documents are not saved with the snapshot. Existing transcript text may independently include information the user typed. The prior `saveRun` preference is an independent legacy recommendation-run option, not a substitute for snapshot consent.

## Schema and limits
- `OccCoachingSnapshot` records are attached to user-owned `OccConversation` records, using a unique **message sequence** to preserve timeline placement. The record is `schemaVersion:1`, `kind:review|interview`, `payload:Json`, with a consent timestamp. Deleting a conversation cascades to its snapshots.
- Incoming records pass the P6A exact-key, bounded version-1 contract, a batch parser (maximum 40), and server-side validation against an existing **assistant** turn of the correct event type. Unsupported/fabricated CV evidence is not independently verified by the storage schema. No raw provider payload, hidden prompt or full source document fields are accepted.
- Session transcript rewrites **delete previously consented snapshots** inside the same transaction to avoid stale sequence associations. Saving them again requires a **new explicit opt-in**.
- All read/write/delete endpoints require existing private beta access and user-specific conversation ownership. GET responses use `Cache-Control: private, no-store`.
- Opening a saved conversation restores verified version-1 cards in read-only mode. Missing source CV/JD is explicitly disclosed. No background AI call or automatic edit is triggered on restore.

## Retention and removal
No automatic expiry is implemented. Retention continues until the user deletes the structured results, deletes the containing conversation, deletes the account through existing cascades, or a future documented retention policy changes. Snapshot deletion leaves the text transcript intact; deleting the conversation cascades to both. This distinction must remain clear in UI.

## Security and evaluation
- P6B's self-reported CV evidence cannot be considered independently verified. Profession-diverse human evaluation #241 remains mandatory for public launch.
- Test cross-user 404s, 403s, reject non-consent, reject hidden fields/oversize, reject invalid message sequence and type, owner-scoped read/delete, rerender historical cards, 390px mobile screenshots, no accidental CV/JD attachment persistence.
- Do not print or archive real user CVs, interview answers, profile data or credentials in public CI artifacts.

## Deployment
Run the Prisma migration as part of the existing reviewed migration process **before** enabling the P6B UI. Do not merge onto main before P7D #267 and independent CI green. No production database writes are requested from this branch.

## Update 2026-12-28: suggested edits and decisions in saved Copilot chats

The product owner asked that a saved Copilot chat still show, after a reload, what was suggested and what the user approved or declined. For that case only, this replaces the rule above that every stored CV excerpt needs a separate opt-in. Interview answers and coaching snapshots still need it.

- **Where:** `OccMessage.record`, validated by `src/lib/occ/chatRecord.ts` on write and again on read. Unknown fields, and records on the user's own messages, are refused.
- **What:** the wording before and after each change, labels, the outcome and what was skipped. At most 12,000 bytes a message. Never a whole CV, job description, prompt or raw provider reply.
- **Images:** not stored. Before and after pages are redrawn from the CV's existing revision history, for its owner only.
- **Who:** only chats that are already saved (Career plan). Nothing changes for chats that are not saved.
- **Use:** read-only history. It cannot apply a change, no AI request is repeated. When the user continues the chat, the interpreter gets a short note of recent decisions (labels, and up to 90 characters of each approved or declined change) with the recent messages, so it does not repeat a declined suggestion.
- **Removal:** deleted with the chat or the account, and included in the account export. Deleting the CV removes its images.
- **Notice:** the privacy page now names suggested and decided changes.
