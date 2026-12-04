import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { eligibleRun } from "./hosted-reuse.mjs";

const repo = "darothub/orire";
const sha = /^[a-f0-9]{40}$/;
const supported = /^(feat|fix|refactor|test|chore)\/.+/;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function awaitValidation({ api, identity, deadline, now = Date.now, pause = sleep, log = console.log }) {
  const { head, base, branch } = identity;
  const repository = await api("");
  const workflow = await api("/actions/workflows/ci.yml");
  if (repository.full_name !== repo || !Number.isSafeInteger(repository.id) || !Number.isSafeInteger(workflow.id)) throw new Error("Unexpected repository or workflow");
  const query = new URLSearchParams({ event: "push", head_sha: head, branch, per_page: "30" });
  let previous;
  while (now() < deadline) {
    const result = await api("/actions/workflows/" + workflow.id + "/runs?" + query);
    const run = result.workflow_runs?.[0];
    if (run) {
      if (run.id !== previous) { log("Candidate CI: " + run.html_url); previous = run.id; }
      if (run.status === "completed") {
        if (run.conclusion !== "success") throw new Error("Branch validation " + run.conclusion + ": " + run.html_url);
        if (!Number.isSafeInteger(run.run_attempt) || run.run_attempt < 1) throw new Error("Missing run attempt");
        const result = await api("/actions/runs/" + run.id + "/attempts/" + run.run_attempt + "/jobs?per_page=100");
        if (result.total_count !== result.jobs?.length) throw new Error("Incomplete job listing");
        if (!eligibleRun(run, result.jobs, { head, base, branch, repoId: repository.id, workflowId: workflow.id, sameTree: true, samePolicy: true, sameRepo: true })) throw new Error("Full branch evidence missing or stale: " + run.html_url + ". Update branch or rerun complete CI.");
        return run;
      }
    }
    await pause(10000);
  }
  throw new Error("Timed out waiting for authoritative branch CI; no PR created.");
}

function cmd(program, args, capture = true) {
  const result = spawnSync(program, args, { encoding: "utf8", stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit", timeout: 120000 });
  if (result.error || result.status !== 0) throw new Error(program + " command failed (" + (result.status ?? result.signal ?? "spawn error") + ")");
  return result.stdout?.trim() ?? "";
}
// Separate the final submission decision from CLI transport for race regression tests.
export async function submitValidated({ validate, assertCurrent, findExisting, create, identity }) {
  const run = await validate();
  await assertCurrent();
  const confirmed = await validate();
  if (confirmed.id !== run.id || confirmed.run_attempt !== run.run_attempt) throw new Error("Validation attempt changed; run pr:ready again");
  await assertCurrent();
  const existing = await findExisting();
  if (existing.length) {
    if (existing.length !== 1 || existing[0].headRefOid !== identity.head) throw new Error("Existing PR identity mismatch");
    return { existing: existing[0] };
  }
  // Check again after the PR lookup; GitHub's strict merge gate handles the
  // unavoidable race between this read and the subsequent create request.
  await assertCurrent();
  await create(run);
  return { run };
}

export async function main() {
  const git = (...args) => cmd("git", args);
  process.chdir(git("rev-parse", "--show-toplevel"));
  const origin = git("remote", "get-url", "origin");
  const pushOrigin = git("remote", "get-url", "--push", "origin");
  const canonical = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)darothub\/orire(?:\.git)?\/?$/i;
  if (!canonical.test(origin) || !canonical.test(pushOrigin)) throw new Error("Expected canonical Orire origin");
  const branch = git("symbolic-ref", "--short", "HEAD");
  if (!supported.test(branch)) throw new Error("Use a supported feature branch");
  if (git("status", "--porcelain", "--untracked-files=all")) throw new Error("Commit all changes first");
  const head = git("rev-parse", "HEAD");
  git("fetch", "origin", "refs/heads/main:refs/remotes/origin/main");
  const base = git("rev-parse", "refs/remotes/origin/main");
  if (![head, base].every(x => sha.test(x))) throw new Error("Invalid candidate");
  git("merge-base", "--is-ancestor", base, head);
  cmd("gh", ["auth", "status", "--hostname", "github.com"], false);
  const api = async path => JSON.parse(cmd("gh", ["api", "--hostname", "github.com", "repos/" + repo + path]));
  const assertCurrent = async () => {
    const [remoteHead, remoteBase] = await Promise.all([api("/git/ref/heads/" + branch.split("/").map(encodeURIComponent).join("/")), api("/git/ref/heads/main")]);
    if (remoteHead.object?.sha !== head || remoteBase.object?.sha !== base || git("rev-parse", "HEAD") !== head || git("status", "--porcelain", "--untracked-files=all")) throw new Error("Candidate or main changed; revalidate before opening PR.");
  };
  cmd("git", ["push", "-u", "origin", head + ":refs/heads/" + branch], false);
  await assertCurrent();
  let calls = 0;
  const result = await submitValidated({
    identity: { head, base, branch },
    validate: () => awaitValidation({ api, identity: { head, base, branch }, deadline: Date.now() + (++calls === 1 ? 45 * 60 * 1000 : 60000) }),
    assertCurrent,
    findExisting: () => JSON.parse(cmd("gh", ["pr", "list", "--repo", repo, "--head", branch, "--base", "main", "--state", "open", "--json", "url,headRefOid"])),
    create: run => cmd("gh", ["pr", "create", "--repo", repo, "--base", "main", "--head", branch, "--title", git("log", "-1", "--format=%s", head), "--body", "Full authoritative branch CI passed: " + run.html_url + "\n\nCandidate: " + head + "\nIntegration target: " + base + "\n\nRequired PR integration gate remains authoritative."], false),
  });
  if (result.existing) console.log("Existing validated PR: " + result.existing.url);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
