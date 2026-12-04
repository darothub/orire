import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import { createAppReporter } from "./trusted-github-reporter.mjs";
import { checkName } from "./trusted-controller.mjs";
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const head = "a".repeat(40), appId = 123, installationId = 456, repositoryId = 789;
const now = () => Date.parse("2026-12-04T12:00:00Z");
function fixture() {
  const calls = [];
  let existing = [], fail = null;
  const check = body => ({ id: 42, name: checkName, head_sha: head, app: { id: appId }, status: body.status, conclusion: body.conclusion });
  const fetchImpl = async (url, opts) => {
    const path = new URL(url).pathname;
    const body = opts.body ? JSON.parse(opts.body) : undefined;
    calls.push({ path, url, opts, body });
    let result;
    if (fail === path) return { ok: false, status: 403 };
    if (path === "/app/installations/456") result = { app_id: appId };
    else if (path.endsWith("/access_tokens")) result = { token: "fixture-token", expires_at: new Date(now() + 3600000).toISOString() };
    else if (path.endsWith("/commits/" + head + "/check-runs")) result = { total_count: existing.length, check_runs: existing };
    else if (path.endsWith("/check-runs") || path.endsWith("/check-runs/42")) result = check(body);
    else throw new Error("Unexpected API path");
    return { ok: true, json: async () => result };
  };
  const reporter = createAppReporter({ appId, installationId, repositoryId, appPrivateKey: privateKey, fetchImpl, now });
  return { calls, reporter, setExisting: x => { existing = x; }, fail: x => { fail = x; } };
}
test("real RSA JWT and least-privilege token scope; publish successful check", async () => {
  const f = fixture();
  const c = await f.reporter.begin(head);
  const jwt = f.calls[0].opts.headers.Authorization.slice(7);
  const [h, p, s] = jwt.split(".");
  assert.equal(verify("RSA-SHA256", Buffer.from(h + "." + p), publicKey, Buffer.from(s, "base64url")), true);
  assert.equal(JSON.parse(Buffer.from(p, "base64url")).iss, String(appId));
  assert.deepEqual(f.calls[1].body, { repository_ids: [repositoryId], permissions: { checks: "write", contents: "read" } });
  const envelope = { payload: "example", signature: "example" };
  await f.reporter.success(c, envelope);
  const last = f.calls.at(-1);
  assert.equal(last.body.conclusion, "success");
  assert.deepEqual(JSON.parse(last.body.output.text), envelope);
  assert.equal(f.calls.filter(c => c.path.endsWith("/access_tokens")).length, 1);
});
test("failure publication clears signed output; duplicate attempts rejected", async () => {
  const f = fixture();
  const c = await f.reporter.begin(head);
  await f.reporter.failure(c);
  assert.equal(f.calls.at(-1).body.conclusion, "failure");
  assert.equal(f.calls.at(-1).body.output.text, "");
  f.setExisting([{ name: checkName, app: { id: appId } }]);
  await assert.rejects(f.reporter.begin(head), /Existing/);
  f.setExisting([{ name: checkName, app: { id: appId } }, { name: checkName, app: { id: appId } }]);
  await assert.rejects(f.reporter.begin(head), /Ambiguous/);
});
test("API failure or invalid handle cannot claim successful publication", async () => {
  const f = fixture();
  const c = await f.reporter.begin(head);
  f.fail("/repos/darothub/orire/check-runs/42");
  await assert.rejects(f.reporter.success(c, { payload: "x", signature: "y" }), /HTTP 403/);
  await assert.rejects(f.reporter.failure({ id: -1, head }));
});
test("oversized evidence is rejected before API call", async () => {
  const f = fixture();
  const c = await f.reporter.begin(head);
  const before = f.calls.length;
  await assert.rejects(f.reporter.success(c, { payload: "x".repeat(60001) }));
  assert.equal(f.calls.length, before);
});
