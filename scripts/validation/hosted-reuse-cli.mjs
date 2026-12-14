import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { eligibleRun } from "./hosted-reuse.mjs";
import { policyChangeRequiresFullCI } from "./policy-paths.mjs";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
const repo = process.env.GITHUB_REPOSITORY;
const token = process.env.GITHUB_TOKEN;
const sha = /^[a-f0-9]{40}$/;
const output = (name, value) => appendFileSync(process.env.GITHUB_OUTPUT, name + "=" + value + "\n");
const summary = text => appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + "\n");
async function api(path) {
  const response = await fetch("https://api.github.com/repos/" + repo + "/" + path, {
    headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("GitHub evidence API HTTP " + response.status);
  return response.json();
}
const pr = event.pull_request;
const base = pr?.base.sha ?? (process.env.GITHUB_REF === "refs/heads/main" && sha.test(event.before ?? "") && !/^0+$/.test(event.before) ? event.before : git("rev-parse", "refs/remotes/origin/main"));
if (!sha.test(base)) throw new Error("Invalid integration target");
output("base", base);
let reused = false;
try {
  if (process.env.GITHUB_EVENT_NAME !== "pull_request" || !pr || pr.base.ref !== "main" ||
      pr.head.repo.id !== event.repository.id || !sha.test(pr.head.sha) ||
      process.env.ORIRE_REUSE_ENABLED !== "true") throw new Error("Reuse disabled or not an eligible same-repository PR");
  // A branch run validates the same tree only when the target is an ancestor
  // and GitHub's actual PR merge tree is byte-for-byte identical.
  git("merge-base", "--is-ancestor", base, pr.head.sha);
  const sameTree = git("rev-parse", pr.head.sha + "^{tree}") === git("rev-parse", "HEAD^{tree}");
  // Changes to the gate itself must be reviewed and tested independently.
  const changesRaw = git("diff", "--name-status", "--no-renames", "-z", base, pr.head.sha);
  const entries = changesRaw ? changesRaw.split("\0").filter(Boolean) : [];
  if (entries.length % 2 !== 0) throw new Error("Invalid change list");
  const changes = [];
  for (let i = 0; i < entries.length; i += 2) changes.push({ status: entries[i], path: entries[i + 1] });
  const samePolicy = !policyChangeRequiresFullCI(changes, path => git("diff", "--no-ext-diff", "--no-textconv", "--no-color", "--unified=0", base, pr.head.sha, "--", path));
  if (!sameTree || !samePolicy) throw new Error("Integration tree or validation policy changed");
  const workflow = await api("actions/workflows/ci.yml");
  const params = new URLSearchParams({ event: "push", head_sha: pr.head.sha, branch: pr.head.ref, per_page: "30" });
  const runs = await api("actions/workflows/" + workflow.id + "/runs?" + params);
  // Never fall back to an older success after a newer failed/incomplete attempt.
  const run = runs.workflow_runs?.[0];
  if (!run || run.conclusion !== "success" || run.status !== "completed") throw new Error("No latest successful branch run");
  const result = await api("actions/runs/" + run.id + "/attempts/" + run.run_attempt + "/jobs?per_page=100");
  const context = { head: pr.head.sha, base, branch: pr.head.ref, repoId: event.repository.id, workflowId: workflow.id, sameTree, samePolicy, sameRepo: true };
  if (result.total_count !== result.jobs?.length) throw new Error("Incomplete job listing");
  if (!eligibleRun(run, result.jobs, context)) throw new Error("Branch run lacks matching complete validation");
  reused = true;
  console.log("Reused authoritative full branch validation: " + run.html_url + " (target " + base + ").");
  summary("Reused authoritative full branch validation: " + run.html_url + " (target " + base + ").");
} catch (error) {
  console.log("Independent CI required: " + error.message);
  summary("Independent CI required: " + error.message);
}
output("reuse", String(reused));
