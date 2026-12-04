import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createVmDriver } from "./trusted-vm-driver.mjs";
const imageDigest = "a".repeat(64);
const identity = { commit: "b".repeat(40), base: "c".repeat(40), tree: "d".repeat(40), lockfileDigest: "e".repeat(64), policyDigest: "f".repeat(64) };
const resources = { cpu: 4, memoryMiB: 8192, diskMiB: 40960, timeoutMs: 7200000 };
function fixture() {
  const calls = [];
  let clock = 1000;
  const json = JSON.stringify({ stats: { expected: 4, unexpected: 0, flaky: 0, skipped: 1 } });
  const response = { create: id => ({ id, imageDigest, isolated: true }), prepare: () => ({ ...identity, nodeMajor: 24 }), stage: () => ({ exitCode: 0, signal: null }), "browser-report": () => ({ json }), destroy: id => ({ id, destroyed: true, processAbsent: true, diskAbsent: true }) };
  const driver = createVmDriver({ supervisor: "/opt/orire/supervisor", imageDigest, now: () => clock, invoke: async (exe, args, opts) => {
    calls.push({ exe, args, opts });
    return { stdout: JSON.stringify(response[args[0]](args[1])) };
  } });
  return { driver, calls, response, json, advance: ms => { clock += ms; } };
}
test("driver uses exact restricted supervisor protocol and hashes browser evidence", async () => {
  const f = fixture();
  const id = await f.driver.create(resources);
  assert.match(id, /^orire-[a-f0-9]{32}$/);
  assert.deepEqual(await f.driver.prepare(id, identity), { ...identity, nodeMajor: 24 });
  await f.driver.runStage(id, "static");
  const result = await f.driver.readBrowserSummary(id, "full");
  assert.equal(result.digest, createHash("sha256").update(f.json).digest("hex"));
  assert.equal(result.passed, 4);
  assert.equal(await f.driver.destroy(id), true);
  assert.deepEqual(f.calls.map(c => c.args[0]), ["create", "prepare", "stage", "browser-report", "destroy"]);
  for (const c of f.calls) {
    assert.equal(c.exe, "/opt/orire/supervisor");
    assert.deepEqual(c.opts.env, { PATH: "/usr/bin:/bin", LANG: "C.UTF-8" });
  }
});
test("reject arbitrary stage, resources, invalid identity and exhausted budget", async () => {
  const f = fixture();
  await assert.rejects(f.driver.create({ ...resources, cpu: 8 }));
  const id = await f.driver.create(resources);
  await assert.rejects(f.driver.runStage(id, "shell"));
  await assert.rejects(f.driver.prepare(id, { ...identity, commit: "bad" }));
  f.advance(7200001);
  await assert.rejects(f.driver.runStage(id, "static"), /budget/);
  assert.equal(await f.driver.destroy(id), true);
});
test("failed provisioning attempts cleanup and rejects unconfirmed destruction", async () => {
  const f = fixture();
  f.response.create = id => ({ id, imageDigest, isolated: false });
  await assert.rejects(f.driver.create(resources), /isolation/);
  assert.deepEqual(f.calls.map(c => c.args[0]), ["create", "destroy"]);
  f.response.destroy = id => ({ id, destroyed: true, processAbsent: false, diskAbsent: true });
  await assert.rejects(f.driver.create(resources), /cleanup/);
});
test("malformed browser data and ambiguous cleanup do not qualify", async () => {
  const f = fixture();
  const id = await f.driver.create(resources);
  f.response["browser-report"] = () => ({ json: "invalid" });
  await assert.rejects(f.driver.readBrowserSummary(id, "full"));
  f.response.destroy = id => ({ id, destroyed: true, processAbsent: true, diskAbsent: false });
  assert.equal(await f.driver.destroy(id), false);
});
