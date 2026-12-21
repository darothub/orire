# Shared persistent CV revision history (Batch 2)

The existing Document is the canonical resource. A private DocumentRevision
captures before/after structured content and template in the transaction that
commits a Studio save or Copilot update. Changes to metadata alone, cancelled
proposals, initial creation and no-op content saves add no revision. The history
does not reconstruct previously lost content or change Version Library semantics.

A linked Copilot approval persists immediately with the exact active revision.
Pending manual edits are preserved as a separate preceding Studio revision;
the approved edit is then recorded as Copilot. Both writes and the active
pointer are atomic. Concurrent/stale targets fail closed. Studio autosaves
remain debounced, so multiple unsaved keystrokes form a single saved revision.
Detached temporary drafts remain local until saved; updating a saved CV records
one net revision. Conversation attribution is optional and only attached when an
owned persisted conversation ID is available. Studio native review/refine edits
are identified as Studio saves.

The authenticated CV-resource GET history query returns at most 25 metadata
records per page (descending saved revision timestamp), with an exclusive
cursor. Individual snapshots require the owned document and revision IDs.
History requires the authenticated actor binding, never uses public share
tokens, and is not copied into chat context or telemetry. Deleting a conversation
clears its attribution; deleting the document or account cascades its history.
Full snapshots increase storage proportionally to actual content saves; no
retention cap is applied in this batch to avoid silently losing recovery history.
Batch 3 will consume this history for conversational undo/redo; Batch 4 will
expose history controls and selective restoration in the UI.

Migration is additive; deploy migration before the new application. Rolling back
the application leaves the revision table and already captured history intact.
Do not drop the table as part of application rollback. Older application builds
do not record new history.

## Batch 3 — Conversational undo and redo

Copilot recognizes complete undo/redo commands, including “revert the changes
you just made”. It previews the exact before/after saved snapshot and asks for
approval, with no model call or reconstruction of deleted content. A named
section/employer request is accepted only when the latest whole revision matches
that scope exactly; otherwise the user is offered the whole-change preview
explicitly. Restoring an older revision or only part of a mixed edit is deferred
to selective history controls.

The private resource API accepts an exact expected Document version, direction,
and approved target revision ID, not arbitrary restoration content. The
transaction re-resolves the owned target and, for linked requests, the active
pointer. It verifies the current content against the exact saved snapshot.
Stale, switched, malformed, missing or foreign targets fail closed. Preview and
cancellation never write. Successful restoration preserves title, company,
sharing, baseline and active pointer, and advances the optimistic version.

The additive migration marks prior rows as ordinary edits; new undo and redo
events reference the original edit in the same journal. The journal is append-only
and replayed in chronological order using metadata only, loading the selected
snapshot on demand. Undo moves the logical cursor back, redo moves it forward,
and a divergent new content edit clears redo. No-op saves and metadata-only
changes retain redo. This state is scoped to the saved Document, not the chat.
Unsaved local draft undo/redo stays session-local, and does not mutate previously
saved versions. Missing history (including edits before Batch 2) cannot restore
text that was never captured. A rollback must retain the migration and audit
rows; use a compatible application version when continued restoration is needed.
