import { createPublicKey, verify } from "node:crypto";
import { evidenceErrors, requiredStages, sha } from "./evidence.mjs";

const digest = /^[a-f0-9]{64}$/;
const maxAge = 24 * 60 * 60 * 1000;
const maxRuntime = 2 * 60 * 60 * 1000;
const maxClockSkew = 60 * 1000;

// The trusted controller signs the exact UTF-8 payload bytes, never an
// arbitrary report supplied by a developer. The verifier has no private key.
export function verifyAttestation(envelope, expected, trust, now = Date.now()) {
  try {
    if (!trust || trust.enabled !== true || !trust.publicKey || !trust.runnerId ||
        !Number.isSafeInteger(trust.appId) || trust.appId < 1 ||
        !expected || expected.samePolicy !== true || expected.sameTree !== true ||
        expected.sameRepo !== true || !sha.test(expected.commit ?? "") ||
        !sha.test(expected.base ?? "") || !sha.test(expected.tree ?? "") ||
        !digest.test(expected.lockfileDigest ?? "") || !digest.test(expected.policyDigest ?? "")) return false;
    if (!envelope || typeof envelope.payload !== "string" || envelope.payload.length > 65536 ||
        typeof envelope.signature !== "string" || !/^[A-Za-z0-9+/]{86}==$/.test(envelope.signature)) return false;
    const key = trust.publicKey?.type === "public" ? trust.publicKey : createPublicKey(trust.publicKey);
    if (key.asymmetricKeyType !== "ed25519" || !verify(null, Buffer.from(envelope.payload, "utf8"), key, Buffer.from(envelope.signature, "base64"))) return false;
    const p = JSON.parse(envelope.payload);
    if (p.version !== 1 || p.kind !== "orire.trusted-validation" ||
        p.repository !== "darothub/orire" || p.runnerId !== trust.runnerId ||
        p.appId !== trust.appId || p.policyDigest !== expected.policyDigest ||
        p.lockfileDigest !== expected.lockfileDigest ||
        p.source !== "isolated-runner" || !/^[a-f0-9]{32}$/.test(p.runId ?? "")) return false;
    const start = Date.parse(p.startedAt), end = Date.parse(p.finishedAt);
    if (!Number.isFinite(now) || !Number.isFinite(start) || !Number.isFinite(end) ||
        end < start || end - start > maxRuntime || end > now + maxClockSkew ||
        now - end > maxAge) return false;
    // The shared evidence contract enforces all six browser tiers, including
    // a nonempty passing suite and zero failures/flakes in each.
    if (evidenceErrors(p, expected.commit, expected.base, expected.tree).length) return false;
    if (!requiredStages.every((stage, i) => {
      const s = p.stages[i];
      return s.stage === stage && Array.isArray(s.commands) && s.commands.length > 0 &&
        s.commands.every(c => c.exitCode === 0 && c.signal === null);
    })) return false;
    return true;
  } catch {
    return false;
  }
}

// Check-run provenance must come from GitHub's API, not a caller-supplied
// status or artifact. Ambiguous or superseded checks cannot authorize reuse.
export function trustedCheckEnvelope(checks, expected, trust) {
  try {
    if (!trust?.enabled || !Array.isArray(checks) || !Number.isSafeInteger(trust.appId)) return null;
    const candidates = checks.filter(c => c.name === "Orire trusted local validation" && c.app?.id === trust.appId);
    if (candidates.length !== 1) return null;
    const c = candidates[0];
    if (c.head_sha !== expected.commit || c.status !== "completed" ||
        c.conclusion !== "success" || typeof c.output?.text !== "string" ||
        c.output.text.length > 70000) return null;
    const envelope = JSON.parse(c.output.text);
    return envelope;
  } catch { return null; }
}
