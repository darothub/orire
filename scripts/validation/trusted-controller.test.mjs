import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { validateCandidate } from "./trusted-controller.mjs";
import { verifyAttestation } from "./trusted-attestation.mjs";
import { requiredStages, browserTiers } from "./evidence.mjs";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const now = () => Date.parse("2026-12-04T12:00:00Z");
const identity = { commit: "a".repeat(40), base: "b".repeat(40), tree: "c".repeat(40), lockfileDigest: "d".repeat(64), policyDigest: "e".repeat(64), sameRepo: true, sameTree: true, samePolicy: true };
const request = { commit: identity.commit, branch: "feat/example" };
function fixture() {
  const events = [];
  const result = { passed: true, destroyed: true, nodeMajor: 24, stages: requiredStages.map(stage => ({ stage, passed: true, commands: [{ exitCode: 0, signal: null, args: ["private"] }] })), browsers: browserTiers.map(tier => ({ tier, passed: 1, failed: 0, flaky: 0, skipped: 0, digest: "f".repeat(64) })) };
  const deps = {
    signingKey: privateKey, runnerId: "isolated-orire", appId: 123, now,
    resolveCandidate: async () => ({ ...identity }),
    withLease: async (commit, run) => { assert.equal(commit, identity.commit); return run(); },
    executeIsolated: async () => { events.push("execute"); return result; },
    reporter: {
      begin: async head => { events.push("begin"); assert.equal(head, identity.commit); return 1; },
      success: async (check, envelope) => { events.push("success"); assert.equal(check, 1); assert.equal(verifyAttestation(envelope, identity, { enabled: true, publicKey, runnerId: deps.runnerId, appId: deps.appId }, now()), true); assert.equal(envelope.payload.includes("private"), false); },
      failure: async () => { events.push("failure"); },
    },
  };
  return { deps, result, events };
}
test("controller only signs after successful isolated execution and identity recheck", async () => {
  const { deps, events } = fixture();
  const r = await validateCandidate(request, deps);
  assert.match(r.runId, /^[a-f0-9]{32}$/);
  assert.deepEqual(events, ["begin", "execute", "success"]);
});
test("worker failure or unconfirmed destruction cannot publish success", async () => {
  for (const change of [{ passed: false }, { destroyed: false }, { stages: [] }, { browsers: [] }]) {
    const { deps, result, events } = fixture(); Object.assign(result, change);
    await assert.rejects(validateCandidate(request, deps));
    assert.deepEqual(events, ["begin", "execute", "failure"]);
  }
});
test("target change after execution revokes success", async () => {
  const { deps, events } = fixture(); let calls = 0;
  deps.resolveCandidate = async () => ({ ...identity, base: calls++ ? "f".repeat(40) : identity.base });
  await assert.rejects(validateCandidate(request, deps));
  assert.deepEqual(events, ["begin", "execute", "failure"]);
});
test("invalid request, unauthorized policy or absent lease fails before execution", async () => {
  const { deps, events } = fixture();
  await assert.rejects(validateCandidate({ ...request, branch: "main" }, deps));
  await assert.rejects(validateCandidate(request, { ...deps, withLease: undefined }));
  deps.resolveCandidate = async () => ({ ...identity, samePolicy: false });
  await assert.rejects(validateCandidate(request, deps));
  assert.deepEqual(events, []);
});
test("publication error fails closed", async () => {
  const { deps, events } = fixture(); deps.reporter.success = async () => { throw new Error("network"); };
  await assert.rejects(validateCandidate(request, deps));
  assert.deepEqual(events, ["begin", "execute", "failure"]);
});
