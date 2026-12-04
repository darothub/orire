# Trusted local execution (R2.5.7)

Status: verifier foundation only; not enabled. Hosted validation remains authoritative.

## Architecture decision

Use an independently administered controller with an isolated disposable worker (prefer a dedicated Linux VM, not a developer's ordinary shell or a shared Docker socket). The controller fetches the exact candidate and current main from the canonical repository, verifies ancestry and tree identity, and selects validation policy from protected main. It executes all mandatory stages in a worker without host mounts, signing keys, GitHub write credentials, production secrets or access to the controller. Record actual process outcomes and browser results; destroy worker before publishing. Candidate code and dependency scripts are untrusted. Worker isolation and protected policy require operational acceptance; cryptographic signatures alone do not prove execution.

A dedicated repository-scoped GitHub App publishes a single check run named Orire trusted local validation for each head. Its installation token requires checks:write and contents:read; no administration, deployments or production credentials. Keep the App private key and separate Ed25519 signing key in the controller's protected secret store. Never import developer report files and sign them. Update the same check on retry, first invalidating success to in_progress, and publish failure on unsuccessful validation. Do not leave stale successful checks after a failed attempt. Multiple matching checks are rejected.

## Signed protocol

Envelope JSON: payload (exact UTF-8 JSON string), signature (base64 Ed25519 signature over that string). Payload version 1, kind orire.trusted-validation, repository darothub/orire, source isolated-runner, runnerId, appId, unique random 128-bit hex runId, commit/base/tree, SHA-256 lockfileDigest/policyDigest, nodeMajor 24, startedAt/finishedAt, passed, required stages and browser tiers as in evidence.mjs. Each stage records successful command exit codes and null signals. Only summary evidence, never CVs, traces, credentials or environment dumps, goes in the check output.text. Expiry 24 hours, maximum duration two hours, clock skew one minute. These are initial policy decisions. Verifier rejects ambiguity, missing fields, invalid signatures and unsuccessful outcomes.

## Activation prerequisites

1. Protect CI policy against candidate modification via an independently controlled required workflow or protected review; existing app-bound aggregate check alone is not a hostile-code security boundary.
2. Provision dedicated runner and controller; configure network isolation, resource quotas, immutable policy/image, per-run workspace and disposable database. Test no signing secrets or Docker host socket reachable by candidate.
3. Register/install private repository-scoped GitHub App; keep private credentials outside the checkout. Export only Ed25519 public key, App ID and runner ID into protected verifier configuration.
4. Implement controller execution and publication; use GitHub API authoritative check metadata, not developer status. Validate complete pagination, current head/base/tree, policy/lockfile digest, current check lifecycle and signature.
5. Integrate resolver for both push and PR, disabled by default; main and production remain independently validated. On any mismatch or service error run full hosted CI. Preserve already verified hosted-to-hosted reuse.
6. Exercise valid signed result, wrong app, altered signature, stale base, failed retry, expired proof, policy change, unavailable controller and attempted key access. Confirm full hosted fallback and required integration gate.
7. Measure actual local and hosted runtime separately. No local-to-hosted savings claimed until live acceptance.

No App, keys, VM or trusted controller has been provisioned by this change. Do not enable a skip based only on this verifier or on local advisory status. The repository owner must provision the independent execution environment and approve the trust model.
