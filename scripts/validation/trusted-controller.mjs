import { createPublicKey, randomBytes, sign } from "node:crypto";
import { verifyAttestation } from "./trusted-attestation.mjs";
import { requiredStages, browserTiers } from "./evidence.mjs";

export const checkName = "Orire trusted local validation";

// All adapters must live in an independently administered controller.
// No developer-supplied reports, shell commands or credentials are accepted.
// The worker adapter must execute an isolated job and destroy it before return.
export async function validateCandidate(request, { resolveCandidate, executeIsolated, reporter, withLease, signingKey, runnerId, appId, now = Date.now }) {
  if (!/^[a-f0-9]{40}$/.test(request?.commit ?? "") || !/^(feat|fix|refactor|test|chore)\/[a-zA-Z0-9._/-]+$/.test(request?.branch ?? "")) throw new Error("Invalid candidate");
  if (!runnerId || !Number.isSafeInteger(appId) || appId < 1 || !withLease) throw new Error("Trusted controller configuration missing");
  const publicKey = createPublicKey(signingKey);
  if (publicKey.asymmetricKeyType !== "ed25519") throw new Error("Expected Ed25519 signing key");
  return withLease(request.commit, async () => {
    const identity = await resolveCandidate(request);
    if (identity.commit !== request.commit || identity.sameRepo !== true || identity.samePolicy !== true || identity.sameTree !== true) throw new Error("Candidate is not eligible");
    const check = await reporter.begin(identity.commit);
    const startedAt = new Date(now()).toISOString();
    try {
      const result = await executeIsolated(Object.freeze({ ...identity }), { requiredStages: [...requiredStages], browserTiers: [...browserTiers] });
      if (result?.destroyed !== true || result?.passed !== true) throw new Error("Worker failed or cleanup unconfirmed");
      const current = await resolveCandidate(request);
      for (const field of ["commit", "base", "tree", "lockfileDigest", "policyDigest", "samePolicy", "sameTree", "sameRepo"]) {
        if (current[field] !== identity[field]) throw new Error("Candidate or policy changed during execution");
      }
      // Project only the necessary scalar evidence; never publish raw logs,
      // command arguments, environment variables or arbitrary worker fields.
      const payload = JSON.stringify({
        version: 1, kind: "orire.trusted-validation", repository: "darothub/orire",
        runnerId, appId, runId: randomBytes(16).toString("hex"), source: "isolated-runner",
        commit: identity.commit, base: identity.base, tree: identity.tree,
        lockfileDigest: identity.lockfileDigest, policyDigest: identity.policyDigest,
        nodeMajor: result.nodeMajor, passed: true, startedAt, finishedAt: new Date(now()).toISOString(),
        stages: result.stages.map(s => ({ stage: s.stage, passed: s.passed, commands: s.commands.map(c => ({ exitCode: c.exitCode, signal: c.signal })) })),
        browsers: result.browsers.map(b => ({ tier: b.tier, passed: b.passed, failed: b.failed, flaky: b.flaky, skipped: b.skipped, digest: b.digest })),
      });
      const envelope = { payload, signature: sign(null, Buffer.from(payload), signingKey).toString("base64") };
      if (!verifyAttestation(envelope, identity, { enabled: true, publicKey, runnerId, appId }, now())) throw new Error("Incomplete trusted execution evidence");
      await reporter.success(check, envelope);
      return { check, runId: JSON.parse(payload).runId };
    } catch (error) {
      // Never leak candidate-controlled exception messages into check output.
      await reporter.failure(check);
      throw new Error("Trusted validation failed; hosted validation required", { cause: error });
    }
  });
}
