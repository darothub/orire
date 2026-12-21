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

## Batch 6 — evidence-grounded targeted AI editing

A new achievement is never generated from an employer name or job description
alone. Ask `Draft bullet for Employer` or `Draft bullet for Project` to
collect evidence; Copilot asks the user to confirm the action, tools, outcome
and any figures they actually know. Respond with the self-contained command
`Draft bullet for Employer: I reduced build time by 30% using Java.`.
The same command works in Studio Refine's instruction field. The explicit
`Add bullet to Employer: exact wording` operation remains unmetered and
does not invoke AI.

Other supported single-target commands:
- `Improve education University details` (existing wording only).
- `Format education University degree`, `Format certification AWS Certified Developer name`,
  `Format project Orire role`, `Format skill Java in Backend`,
  `Format skill group Backend category`, `Format contact link Portfolio label`.
- Existing numbered/quoted experience and project bullet refinement remains
  available. Missing or ambiguous named targets are clarified, not guessed.

The new single-evidence Refine mode uses the existing authorization, quota,
provider failover and rate-limit path. It sends only a bounded evidence fragment,
not the full CV, JD or previous conversation. The provider returns one value
and cannot select a target. Server and client reject extra output fields,
new or dropped substantive terms and changed quantitative strings. Factual
identifiers (credentials, skill names, roles, labels) permit case/whitespace
normalization only; actual new facts use the explicit editing commands.
The lexical guard may reject good paraphrases and cannot prove semantic
equivalence, so the original facts remain visible and user approval mandatory.
All updates use one deterministic operation with current-reference/revision
checks and preserve sibling records. No schema or rollout changes.

Remaining: richer in-conversation target/evidence collection (guided choices
rather than self-contained commands), multi-target approvals, semantic
duplicate merging and broader profession-diverse factual evaluation. Do not
claim automatic verification of career claims: users confirm their own facts.

## Batch 7 — guided conversations and grouped scoped approvals

Copilot keeps a pending request tied to the exact attached CV and conversation.
Where two employers share a name, or a bullet or field is ambiguous, it offers
labelled choices with role/date, existing wording and section where available.
Pick a numbered option or its exact label, then reply with confirmed facts in
your own words. No paid generation runs until the target and evidence are
available. Choose Cancel request (or type cancel) to discard the pending
request. Pending selections are in-memory per conversation, not replayed on
reload; changing the CV or account invalidates them.

Use an explicit bounded edit list when you want independent changes together:

```text
Edit list:
Set summary to Payment engineer.
Add skill to Backend: Kotlin
Draft bullet for Employer: I built an accessible editor.
```

All 2–5 operations resolve against one immutable draft before any AI call.
One monthly refine is charged per AI-assisted item, with an explicit generation
confirmation. If any generation fails or targets overlap, the group does not
produce a partial result. Earlier successful generation can still consume
quota. Review or skip each item and approve the selected subset together.
The selected operations and exact after-state are checked by the existing
server-side ownership and revision guards; one successful grouped approval
creates one revision. Nested/overlapping batches and stale positional
operations are rejected. The same shared apply contract protects the Studio
resource, and its revision can be undone through existing history.

`Find similar bullets in Employer` and `Find similar skills in Backend` offer
the highest overlapping-word candidate pair in that one list. This is a
conservative lexical candidate finder, **not** semantic equivalence detection.
Choose which fact to retain or cancel; the exact proposed removal requires
confirmation and never automatically combines or deletes achievements.

Remaining: broader natural-language multi-edit intent and guided choices in
Studio Refine, cross-entry/semantic merging only with evidence and evaluation,
profession-diverse factual benchmark and final Copilot/Studio parity review.
No schema migration, rollout, quota-policy or CI-policy change.
