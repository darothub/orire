import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { verifyAttestation, trustedCheckEnvelope } from "./trusted-attestation.mjs";
import { requiredStages, browserTiers } from "./evidence.mjs";
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const now = Date.parse("2026-12-04T12:00:00Z");
const expected = { commit: "a".repeat(40), base: "b".repeat(40), tree: "c".repeat(40), lockfileDigest: "d".repeat(64), policyDigest: "e".repeat(64), samePolicy: true, sameTree: true, sameRepo: true };
const trust = { enabled: true, appId: 123, runnerId: "isolated-orire", publicKey };
const report = () => ({ version: 1, kind: "orire.trusted-validation", repository: "darothub/orire", runnerId: trust.runnerId, appId: trust.appId, commit: expected.commit, base: expected.base, tree: expected.tree, lockfileDigest: expected.lockfileDigest, policyDigest: expected.policyDigest, source: "isolated-runner", runId: "f".repeat(32), nodeMajor: 24, passed: true, startedAt: new Date(now - 600000).toISOString(), finishedAt: new Date(now - 1000).toISOString(), stages: requiredStages.map(stage => ({ stage, passed: true, commands: [{ exitCode: 0, signal: null }] })), browsers: browserTiers.map(tier => ({ tier, passed: 1, failed: 0, flaky: 0, skipped: 0, digest: "d".repeat(64) })) });
function envelope(p = report(), key = privateKey) {
  const payload = JSON.stringify(p);
  return { payload, signature: sign(null, Buffer.from(payload), key).toString("base64") };
}
test("accept exact successful signed isolated validation", () => assert.equal(verifyAttestation(envelope(), expected, trust, now), true));
test("disabled trust or incorrect policy and candidate never authorize reuse", () => {
  assert.equal(verifyAttestation(envelope(), expected, { ...trust, enabled: false }, now), false);
  for (const change of [{ sameTree: false }, { samePolicy: false }, { sameRepo: false }, { base: "f".repeat(40) }, { policyDigest: "a".repeat(64) }, { lockfileDigest: "f".repeat(64) }]) assert.equal(verifyAttestation(envelope(), { ...expected, ...change }, trust, now), false);
});
test("signature tampering and attacker key rejected", () => {
  const e = envelope(); e.payload += " ";
  assert.equal(verifyAttestation(e, expected, trust, now), false);
  assert.equal(verifyAttestation(envelope(report(), generateKeyPairSync("ed25519").privateKey), expected, trust, now), false);
});
test("correct signature cannot rescue failed or incomplete evidence", () => {
  for (const change of [{ passed: false }, { source: "local-untrusted" }, { stages: [] }, { browsers: [] }, { appId: 99 }, { runnerId: "other" }, { repository: "other/repo" }]) assert.equal(verifyAttestation(envelope({ ...report(), ...change }), expected, trust, now), false);
  const p = report(); p.browsers[0].flaky = 1;
  assert.equal(verifyAttestation(envelope(p), expected, trust, now), false);
  const q = report(); q.stages[0].commands[0].exitCode = 1;
  assert.equal(verifyAttestation(envelope(q), expected, trust, now), false);
});
test("stale, future and reversed timestamps fail", () => {
  for (const change of [{ startedAt: "2026-12-01T11:00:00Z", finishedAt: "2026-12-01T11:10:00Z" }, { finishedAt: "2026-12-04T13:00:00Z" }, { startedAt: "2026-12-04T12:00:00Z" }, { finishedAt: "invalid" }]) assert.equal(verifyAttestation(envelope({ ...report(), ...change }), expected, trust, now), false);
});
test("check provenance requires unique successful app-bound check for exact head", () => {
  const e = envelope();
  const check = { name: "Orire trusted local validation", app: { id: trust.appId }, head_sha: expected.commit, status: "completed", conclusion: "success", output: { text: JSON.stringify(e) } };
  assert.deepEqual(trustedCheckEnvelope([check], expected, trust), e);
  for (const checks of [[], [check, check], [{ ...check, app: { id: 99 } }], [{ ...check, conclusion: "failure" }], [{ ...check, head_sha: expected.base }], [{ ...check, status: "in_progress" }]]) assert.equal(trustedCheckEnvelope(checks, expected, trust), null);
});
