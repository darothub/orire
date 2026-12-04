import { test } from "node:test";
import assert from "node:assert/strict";
import { createIsolatedWorker } from "./trusted-worker.mjs";
import { requiredStages, browserTiers } from "./evidence.mjs";
const identity = { commit: "a".repeat(40), base: "b".repeat(40), tree: "c".repeat(40), lockfileDigest: "d".repeat(64), policyDigest: "e".repeat(64), sameRepo: true, sameTree: true, samePolicy: true };
const plan = { requiredStages, browserTiers };
function fixture() {
  const events = [];
  const driver = {
    create: async () => { events.push("create"); return "vm-1"; },
    prepare: async () => { events.push("prepare"); return { ...identity, nodeMajor: 24 }; },
    runStage: async (vm, stage) => { events.push(stage); return { exitCode: 0, signal: null, report: { stage, passed: true, commands: [{ exitCode: 0, signal: null }] } }; },
    readBrowserSummary: async (vm, tier) => ({ tier, passed: 1, failed: 0, flaky: 0, skipped: 0, digest: "f".repeat(64) }),
    destroy: async () => { events.push("destroy"); return true; },
  };
  return { driver, events };
}
test("successful worker executes every mandatory stage and destroys VM", async () => {
  const { driver, events } = fixture();
  const result = await createIsolatedWorker(driver)(identity, plan);
  assert.equal(result.passed, true);
  assert.equal(result.destroyed, true);
  assert.equal(result.browsers.length, browserTiers.length);
  assert.deepEqual(events, ["create", "prepare", ...requiredStages, "destroy"]);
});
test("wrong checkout or node version still destroys VM", async () => {
  const { driver, events } = fixture();
  driver.prepare = async () => ({ ...identity, nodeMajor: 22 });
  await assert.rejects(createIsolatedWorker(driver)(identity, plan));
  assert.equal(events.at(-1), "destroy");
});
test("successful report cannot override failed outer process exit", async () => {
  const { driver, events } = fixture();
  driver.runStage = async (vm, stage) => ({ exitCode: 1, signal: null, report: { stage, passed: true, commands: [{ exitCode: 0, signal: null }] } });
  await assert.rejects(createIsolatedWorker(driver)(identity, plan));
  assert.equal(events.at(-1), "destroy");
});
test("flaky or missing browser evidence rejects result and cleans up", async () => {
  const { driver, events } = fixture();
  driver.readBrowserSummary = async () => ({ flaky: 1 });
  await assert.rejects(createIsolatedWorker(driver)(identity, plan));
  assert.equal(events.at(-1), "destroy");
});
test("unconfirmed destruction never returns successful evidence", async () => {
  const { driver } = fixture();
  driver.destroy = async () => false;
  await assert.rejects(createIsolatedWorker(driver)(identity, plan), /cleanup/);
});
test("policy downgrade rejected before VM provisioning", async () => {
  const { driver, events } = fixture();
  await assert.rejects(createIsolatedWorker(driver)(identity, { ...plan, requiredStages: ["static"] }));
  assert.deepEqual(events, []);
});
