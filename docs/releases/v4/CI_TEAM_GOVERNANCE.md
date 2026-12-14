# CI-07 — Team governance

## Verified current ruleset

Repository ruleset 24872147 is active on the default branch. PR required, strict up-to-date required status Validation · Integration gate (GitHub Actions integration ID 15368), deletion and non-fast-forward prohibited, no bypass actors. Required approvals = 0, owner review = false, stale review dismissal = false, conversation resolution = false. This supports a single maintainer; it is not independent enforcement of policy changes. Collaborator access was not verifiable through the connector.

## Solo mode (current)

CODEOWNERS proposes @darothub as initial steward based on repository owner namespace; verify it resolves to an eligible individual with write access in GitHub before enabling review enforcement. No invented teams or additional reviewers. Review workflow diffs manually, keep hosted integration gate required, do not merge failed/stale results. No admin rule changes made by this PR.

## Team mode (before additional write access)

Owner must verify eligible reviewers and configure Settings > Rules > Rulesets > protection:
- Retain existing required check and strict up-to-date behavior, no bypass actors, PR required, no force pushes or deletion.
- Require at least one independent approving review; require CODEOWNERS review; dismiss stale approvals; require approval of most recent reviewable push by someone other than the pusher; require conversation resolution.
- Ensure two or more eligible maintainers can independently review each other's changes; update CODEOWNERS to verified team/individuals.
- Restrict administration, use least privilege, audit Actions permissions, avoid production secrets in PR jobs. If supported by the organization/plan, require a centrally managed workflow from an independently controlled repository. Otherwise code-owner review is the independent protection for policy changes.
- Test attempted direct push, missing approval, stale approval, changed policy, failed status and successful independent review on a harmless branch/PR before declaring enforced team mode.

GitHub Actions integration ID does not identify a unique workflow: candidate-controlled workflows can emit same-named checks. CODEOWNERS alone only requests review; it cannot prevent merging until rules enforce reviews. Independent review is essential. Do not claim adversarial-proof CI. Do not change the ruleset in a way that locks out the sole maintainer.

## Scope

Ownership, onboarding, security reporting, and PR review standards implemented. CI policy path expansion prevents hosted evidence reuse for changes to scripts, tests and configuration; it is defense in depth, not a substitute for independent rules. CI-08 validates actual behavior; CI-09 finalizes onboarding. No production change.

## CI-09 policy refinement

Owner authorized distinguishing product regression additions and newly added migrations from validation machinery. Test deletion/replacement and obvious skip/control changes still force full independent CI; the conservative diff check is not a security boundary or proof of semantic equivalence. Harness, dependency, workflow, scripts, config and ownership changes retain independent validation. No change to review rules, required gate, or main validation.
