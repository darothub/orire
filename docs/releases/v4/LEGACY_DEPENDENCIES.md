# Legacy dependency inventory and controlled exceptions — R2.4.3

Pinned baseline: 56cb867b7f1349d799f551040c50e672905e6c0d (PR #379 main integration; CI 46764267153 passed).

## Inventory

Run `npm run architecture:inventory` to emit deterministic JSON containing source file counts by proposed owner, resolved file-to-file dependencies, cross-domain legacy candidates, composition-to-legacy dependencies, unresolved internal references and nonliteral dynamic imports. The inventory uses TypeScript resolution and includes aliases, relative imports, reexports and type-only/literal dynamic imports. Tests and declaration files are excluded. The ownership classifier is a provisional mapping of source paths, not proof of resource ownership or a full runtime call graph.

| Context | Legacy source group | Migration |
|---|---|---|
| Identity | lib/auth, auth routes | R2.6 |
| Billing | lib/billing, plan, entitlement, billing/usage actions and webhook | R2.7 |
| Documents | lib/cv, ingest, tailor, cv/library/facts actions, OCC version endpoints | R2.8 |
| OCC | lib/occ and OCC routes except separately owned application/version resources | R2.5, R2.9 |
| Applications | OCC applications routes and applicationSave | R2.10 |
| Templates | lib/templates | R2.11 |
| Publishing | lib/export, share | R2.11 |
| Privacy | lib/consent, legal, lifecycle, account action | R2.12 |

Presentation and shared technical infrastructure are classified separately; ambiguous files are unclassified and require review. Mixed-responsibility legacy files are deliberately not moved by this PR.

## Ratchet

CI compares exact resolved cross-domain file pairs with the fixed baseline checkout, not a baseline generated from the candidate itself. Existing edges are tolerated temporarily; new pairs fail. Public module contract imports remain allowed. Baseline changes require explicit architecture review; never refresh automatically to make CI green. The pinned baseline is an initial ceiling, not a monotonic removal ledger: previously removed baseline edges could reappear unless the baseline is narrowed. R2.4.4 must address this and review unresolved/dynamic edges and legacy cycles. Existing strict governed-module checker remains in effect, with no legacy exception bypass.

Composition adapters importing legacy lib code require an exact file pair in legacy-exceptions.json, with responsible context, reason and removal milestone. Unregistered and stale entries fail. Register changes require review; no wildcard exceptions. The initial three entries preserve current session resolution, entitlement calculation and synthetic test compatibility; removal targets R2.6/R2.7. Exceptions do not waive security, privacy or release acceptance.

## Reproduce

Use a separate clean checkout of the pinned baseline (e.g. git worktree add --detach ../orire-architecture-baseline 56cb867b7f1349d799f551040c50e672905e6c0d), then run ORIRE_ARCH_BASELINE=../orire-architecture-baseline npm run architecture:legacy. Remove the temporary worktree when done. CI creates its own pinned checkout, removes it before typecheck, and reports aggregate counts. No production credentials or customer data are involved.

## Limitations and acceptance

This first ratchet governs classified cross-domain source edges and composition-to-legacy lib imports, not every host/platform dependency, function call or database access. Unresolved and dynamic references are reported, not automatically forbidden in legacy code. Legacy cycles are not fully enumerated by this inventory; governed-module cycle checks remain active. Actual repository inventory counts and CI execution must be verified before marking R2.4.3 complete. R2.4.4 hardens classification, cycle reporting and exception ratcheting. No runtime, schema, flag or billing changes.

## R2.4.4 hardening

The original pinned ceiling remains; CI additionally compares the current graph with the trusted PR target SHA (or previous push SHA). Removed cross-domain edges cannot be restored on a current target without failing. Require up-to-date PR CI before merge; a stale target cannot prove monotonicity. Manual dispatch uses the original ceiling and is not equivalent to PR acceptance. The graph enumerates cyclic edges via strongly connected components; new cyclic edges, unresolved internal references, computed dependency locations and unclassified source paths fail against the predecessor. Existing entries remain debt, not approval. File-level computed dependency tracking does not distinguish multiple expressions in one file. Static analysis cannot prove runtime graph completeness or forbid all dependency injection bypasses. Governed facades and composition require server-only markers; shared primitives reject framework/ORM imports and computed dependencies. Run full regression before R2.5. Local validation now additionally requires ORIRE_ARCH_PREVIOUS and ORIRE_ARCH_PREVIOUS_SHA pointing to a clean trusted target checkout.
