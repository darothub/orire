import { test } from "node:test";
import assert from "node:assert/strict";
import { awaitValidation } from "./pr-ready.mjs";

const identity = { head: "a".repeat(40), base: "b".repeat(40), branch: "feat/example" };
const run = { id: 111, run_attempt: 1, head_sha: identity.head, head_branch: identity.branch, event: "push", status: "completed", conclusion: "success", head_repository: { id: 123 }, repository: { id: 123 }, workflow_id: 456, path: ".github/workflows/ci.yml", html_url: "https://github.com/darothub/orire/actions/runs/111" };
const job = (name, steps) => ({ name, status: "completed", conclusion: "success", steps: ["Integration target " + identity.base, ...steps].map(name => ({ name, status: "completed", conclusion: "success" })) });
const jobs = () => [
  job("Lint · Typecheck · Unit tests", ["Run node scripts/validation/run.mjs static", "Prevent growth of legacy cross-domain dependencies", "Run node scripts/validation/run.mjs types-unit"]),
  job("E2E · Playwright", ["Apply Prisma schema to CI Postgres", "Verify Chromium can launch", "Build once for browser tests", "Verify strict V4 rollout modes and legacy-only denial", "Verify independent OCC AI kill switch", "Run V4 Copilot browser regression", "Run full Playwright regression"]),
];
function fixture({ runs = [[run]], jobList = jobs(), total = jobList.length } = {}) {
  let clock = 0, poll = 0;
  const paths = [];
  const api = async path => {
    paths.push(path);
    if (path === "") return { full_name: "darothub/orire", id: 123 };
    if (path === "/actions/workflows/ci.yml") return { id: 456 };
    if (path.startsWith("/actions/workflows/456/runs?")) return { workflow_runs: runs[Math.min(poll++, runs.length - 1)] };
    if (path === "/actions/runs/111/attempts/1/jobs?per_page=100") return { total_count: total, jobs: jobList };
    throw new Error("Unexpected API path " + path);
  };
  return { paths, opts: { api, identity, deadline: 30000, now: () => clock, pause: async ms => { clock += ms; }, log: () => {} } };
}
test("waits for exact push run, then verifies all mandatory steps", async () => {
  const f = fixture({ runs: [[], [{ ...run, status: "in_progress", conclusion: null }], [run]] });
  assert.equal(await awaitValidation(f.opts), run);
  assert.ok(f.paths.some(p => p.includes("head_sha=" + identity.head) && p.includes("branch=feat%2Fexample")));
});
test("newest failed run cannot be replaced with older success", async () => {
  const f = fixture({ runs: [[{ ...run, conclusion: "failure" }, run]] });
  await assert.rejects(awaitValidation(f.opts), /failure/);
});
test("cancelled, timed out, skipped or stale candidates do not qualify", async () => {
  for (const change of [{ conclusion: "cancelled" }, { conclusion: "timed_out" }, { conclusion: "skipped" }, { head_sha: identity.base }]) {
    const f = fixture({ runs: [[{ ...run, ...change }]] });
    await assert.rejects(awaitValidation(f.opts));
  }
});
test("missing, incomplete or stale job evidence is rejected", async () => {
  const missing = jobs(); missing[1].steps.pop();
  const stale = jobs(); stale[0].steps[0].name = "Integration target " + "c".repeat(40);
  for (const f of [fixture({ jobList: missing }), fixture({ jobList: stale }), fixture({ total: 3 })]) await assert.rejects(awaitValidation(f.opts));
});
test("bounded wait cannot create a PR without branch CI", async () => {
  await assert.rejects(awaitValidation(fixture({ runs: [[]] }).opts), /Timed out/);
});
