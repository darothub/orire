# Structured CV editing — Batch 4

## Problem and boundary

An instruction to refine one bullet must not be interpreted as permission to
replace its containing experience or project highlights array. The first
three structured-edit batches established the deterministic operation contract
and owned resource/revision checks. Batch 4 connects single-item requests to
the existing shared Refine runner and Copilot approval flow.

- In Copilot or Studio Refine, identify the bullet by complete quoted text
  or a unique employer/project and a one-based bullet number (e.g. "Improve
  Mastercard bullet 2"). Unknown, ambiguous, or multi-bullet targets stop
  before AI authorization rather than falling back to whole-CV refinement.
- Send only the selected entry's target highlight in its highlight list.
  Accept exactly one rewrite for that entry, guard its evidence words and
  negation, and reconstruct the result using the single-target operation
  against the original CV. Ignore other provider changes. The conservative
  evidence guard may reject valid paraphrases; it is not proof of factual
  accuracy.
- Existing broad Refine remains a separate explicit workflow. No automatic
  removal or replacement of siblings for a single-item proposal.
- Copilot accepts user-authored additions ("Add bullet to Mastercard: ..."
  or "Add skill to Backend: Kotlin") and corrections to named existing
  entries ("Set education University degree to MSc", "Set project Orire
  role to Founder", "Set certification Cloud Practitioner issuer to AWS").
  These use the existing before/after confirmation, not paid AI generation.
  Unlinked drafts remain unsaved until the existing save action. Linked
  Studio approvals carry the operation to the existing owner/version-checked
  transaction; the route rejects any submitted after state outside its edit.
- The existing shared revision history and restore controls remain in place.
  No schema or rollout-policy changes.

## Remaining scope

Create-entry and merge/deduplicate operations from Batch 3 are still
outstanding. Free-form AI proposals for education, certification, contact and
skill items, arbitrary numbered/quoted multi-target operations, generated
new achievements grounded in explicitly collected evidence, and richer
item-level previews/target selection are not part of this slice. Unsupported
add/remove requests should ask for clarification or use the manual Studio
editor instead of doing a broad rewrite. Do not mark full editing parity
complete until these capabilities and their regression/acceptance evidence
are delivered.

## Validation

Unit coverage exercises selected bullet rewrites, malformed or ambiguous
targets, stale source values, append, contact/entry corrections, and provider
responses attempting to modify unrelated fields. Browser regression uses a
linked saved Studio CV, mocked AI and real persistence; it verifies the
original data before approval, the complete post-edit content, append without
replacement, and two Copilot revisions, with desktop/mobile evidence.
Authoritative acceptance requires full branch CI and PR integration gate.

## Batch 5 — scoped previews and explicit entry lifecycle

The existing Refine review and linked-CV confirmation now display only the
target item (or the explicitly selected groups for a merge). A narrow preview
is allowed only if the entire candidate matches the deterministic operation;
otherwise the full diff is retained. A previously applied bullet rewrite
remains marked applied after an unrelated append, and undo checks the target
value. Studio Refine uses the same deterministic selected-edit application.

Copilot supports explicit commands, with a review before committing:

- `Add education: College | MSc`, `Add experience: Employer | Role`,
  `Add project: Portfolio | Creator`, `Add certification: Name | Issuer`,
  `Add skill group: Backend | Java, Kotlin`, `Add contact link: Portfolio | https://example.com`
- `Remove project Portfolio`, `Remove bullet 2 from Employer`,
  `Move bullet 2 to 1 in Employer`, `Replace bullet 2 in Employer with ...`,
  `Remove skill Java from Backend`.
- `Deduplicate bullets in Employer`, `Deduplicate skills in Backend`,
  `Merge skill group Tools into Backend`.

Create uses only explicit user facts and new IDs. Remove and merge validate
the selected entries and dedup validates the entire selected list. Duplicate
removal is exact-string only and preserves first occurrence and ordering;
merging skill groups preserves all distinct skills, with the destination
group's identity and ordering first. It does not merge unrelated career
records or infer missing facts. Linked writes still use ownership,
revision and deterministic after-state checks; no migration is needed.

Remaining: grounded AI-assisted additions with evidence gathering; AI
revision of non-bullet fields and skill items; ambiguous target selection and
explicit multi-target edits; semantic or cross-entry merging with individual
review; additional parity and acceptance evaluation. The approved visual
design and shared revision history remain unchanged.
