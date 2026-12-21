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

## Batch 4 — Shared visual history and selective restoration

Studio's header and the attached saved CV in Copilot open the same private
revision-history dialog. The timeline shows source/operation, date, and changed
sections; it pages through saved history and loads individual snapshots on
demand. A user selects explicit before/after changes and approves restoration.
The timeline refreshes after a successful operation, with no AI request.

Selective restoration is an inverse patch, not a rollback of the complete
document. Basic fields and stable-ID record fields are independently selectable.
Unique deleted experience/project bullets and skill items are individually
selectable, including multiple adjacent deletions. The original unchanged
anchors and gap order must still match. Unique rewritten/added items are
matched exactly; an unequal-length contiguous rewrite is atomic, and duplicate
or reordered lists and changed record membership use whole-list/section
guards. Ambiguous or changed targets are unavailable, never heuristically
overwritten. Later unrelated content, metadata, sharing, baseline and the
active pointer remain intact. Unsaved/newer local drafts can inspect history,
but must be saved or reopened before restoring it.

The client supplies only the expected Document version, target revision ID,
and selected deterministic change IDs. The server reconstructs and validates
the plan from the owned revision and current saved content in a serializable
transaction; stale, ambiguous, invalid, foreign or already-restored picks fail
as a whole. Studio requires the active binding; Copilot may also restore a
detached saved CV. A successful selective restoration is an append-only
`restore` journal event pointing to the historical target. It is itself a
new undoable edit and clears prior redo. No new database migration is needed
because Batch 3 already introduced the operation and target columns.

Limits: if later changes overlap the selected content or its deletion gap,
the action is refused. Structural collection changes are restored as a whole
only when that collection exactly matches the revision; pre-Batch-2 unsaved
or uncaptured content cannot be reconstructed. This is intentionally not an
automatic merge of conflicting historic edits.
