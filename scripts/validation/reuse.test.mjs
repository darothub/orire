import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findLocalEvidence, verifyLocalEvidence } from "./reuse.mjs";
import { requiredStages, browserTiers, readBrowserReport } from "./evidence.mjs";

const identity = { commit: "a".repeat(40), base: "b".repeat(40), tree: "c".repeat(40), lockfileDigest: "d".repeat(64) };
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "orire-evidence-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const parent = join(root, ".orire-validation", identity.commit);
  const attempt = join(parent, "2026-12-04T08-00-00.000Z");
  mkdirSync(attempt, { recursive: true });
  const stages = requiredStages.map(stage => ({ stage, passed: true, commands: [{ command: "npm", args: ["test"], exitCode: 0, signal: null }] }));
  for (const stage of stages) writeFileSync(join(attempt, stage.stage + ".json"), JSON.stringify(stage));
  for (const tier of browserTiers) {
    mkdirSync(join(attempt, tier));
    writeFileSync(join(attempt, tier, "results.json"), JSON.stringify({ stats: { expected: 1, unexpected: 0, flaky: 0, skipped: 0 } }));
  }
  const report = { version: 1, ...identity, nodeMajor: 24, passed: true, source: "local-untrusted", finishedAt: "2026-12-04T08:01:00Z", stages, browsers: browserTiers.map(tier => readBrowserReport(attempt, tier)) };
  const file = join(attempt, "evidence.json");
  writeFileSync(file, JSON.stringify(report));
  return { root, parent, attempt, file, report };
}
test("complete matching evidence is reusable without running tests", t => {
  const { root, file } = fixture(t);
  const result = findLocalEvidence(root, identity);
  assert.deepEqual(result.errors, []);
  assert.equal(result.file, file);
});
test("different head, target, tree or dependencies require new evidence", t => {
  const { file } = fixture(t);
  for (const key of ["commit", "base", "tree", "lockfileDigest"]) {
    assert.notEqual(verifyLocalEvidence(file, { ...identity, [key]: "e".repeat(identity[key].length) }).errors.length, 0);
  }
});
test("modified browser report cannot be reused", t => {
  const { attempt, file } = fixture(t);
  const path = join(attempt, "copilot", "results.json");
  writeFileSync(path, readFileSync(path, "utf8") + "\n");
  assert.notEqual(verifyLocalEvidence(file, identity).errors.length, 0);
});
test("missing browser or command artifact fails closed", t => {
  const { attempt, file } = fixture(t);
  rmSync(join(attempt, "full", "results.json"));
  assert.notEqual(verifyLocalEvidence(file, identity).errors.length, 0);
});
test("nonzero command exit cannot qualify even when stage is marked passed", t => {
  const { attempt, file, report } = fixture(t);
  report.stages[0].commands[0].exitCode = 1;
  writeFileSync(join(attempt, "static.json"), JSON.stringify(report.stages[0]));
  writeFileSync(file, JSON.stringify(report));
  assert.notEqual(verifyLocalEvidence(file, identity).errors.length, 0);
});
test("latest failed or incomplete attempt prevents reuse of older success", t => {
  const { root, parent, file } = fixture(t);
  mkdirSync(join(parent, "2026-12-04T09-00-00.000Z"));
  assert.notEqual(findLocalEvidence(root, identity).errors.length, 0);
  assert.notEqual(findLocalEvidence(root, identity, file).errors.length, 0);
});
test("untrusted developer evidence cannot claim a trusted source", t => {
  const { file, report } = fixture(t);
  writeFileSync(file, JSON.stringify({ ...report, source: "trusted" }));
  assert.notEqual(verifyLocalEvidence(file, identity).errors.length, 0);
});
