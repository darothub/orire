import { test } from "node:test";
import assert from "node:assert/strict";
import { eligibleRun } from "./hosted-reuse.mjs";
const context = { head: "a".repeat(40), base: "b".repeat(40), branch: "feat/example", repoId: 123, workflowId: 456, sameTree: true, samePolicy: true, sameRepo: true };
const run = { id: 111, head_sha: context.head, head_branch: context.branch, event: "push", status: "completed", conclusion: "success", head_repository: { id: 123 }, repository: { id: 123 }, workflow_id: 456, path: ".github/workflows/ci.yml" };
const job = (name, steps) => ({ name, status: "completed", conclusion: "success", steps: ["Integration target " + context.base, ...steps].map(name => ({ name, status: "completed", conclusion: "success" })) });
const jobs = () => [
  job("Lint · Typecheck · Unit tests", ["Run node scripts/validation/run.mjs static", "Prevent growth of legacy cross-domain dependencies", "Run node scripts/validation/run.mjs types-unit"]),
  job("E2E · Playwright", ["Apply Prisma schema to CI Postgres", "Verify Chromium can launch", "Build once for browser tests", "Verify strict V4 rollout modes and legacy-only denial", "Verify independent OCC AI kill switch", "Run V4 Copilot browser regression", "Run full Playwright regression"]),
];
test("reuses successful authoritative full branch validation", () => assert.equal(eligibleRun(run, jobs(), context), true));
test("different integration tree, policy, repository or target rejects reuse", () => {
  for (const change of [{ sameTree: false }, { samePolicy: false }, { sameRepo: false }, { base: "c".repeat(40) }]) assert.equal(eligibleRun(run, jobs(), { ...context, ...change }), false);
});
test("wrong commit, workflow, event, repo, branch or unsuccessful run cannot qualify", () => {
  for (const change of [{ head_sha: context.base }, { workflow_id: 1 }, { event: "pull_request" }, { head_repository: { id: 1 } }, { head_branch: "feat/other" }, { status: "in_progress" }, { conclusion: "failure" }]) assert.equal(eligibleRun({ ...run, ...change }, jobs(), context), false);
});
test("missing, skipped, failed or incomplete full E2E stage rejects reuse", () => {
  for (const status of ["skipped", "failure", "cancelled", undefined]) {
    const value = jobs(); value[1].steps.at(-1).conclusion = status;
    assert.equal(eligibleRun(run, value, context), false);
  }
  const value = jobs(); value[1].steps.pop();
  assert.equal(eligibleRun(run, value, context), false);
});
test("advisory status, incomplete job metadata and duplicate job names cannot qualify", () => {
  assert.equal(eligibleRun({ state: "success" }, jobs(), context), false);
  assert.equal(eligibleRun(run, [], context), false);
  const value = jobs(); value.push(value[1]);
  assert.equal(eligibleRun(run, value, context), false);
});
