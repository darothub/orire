import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomBytes, createHash } from "node:crypto";
import { requiredStages, browserTiers, evidenceErrors, readBrowserReport } from "./evidence.mjs";
import { findLocalEvidence, digest } from "./reuse.mjs";

const mode = process.argv[2] ?? "pr";
const modes = { fast: ["static", "legacy", "types-unit"], build: ["build"], e2e: ["prepare-e2e", "build", "rollout", "ai-off", "copilot", "full"], pr: requiredStages, ready: requiredStages };
function cmd(program, args, options = {}) {
  const result = spawnSync(program, args, { encoding: "utf8", stdio: options.capture ? ["ignore", "pipe", "inherit"] : "inherit", cwd: options.cwd, env: options.env });
  if (result.error || result.status !== 0) throw new Error(program + " failed: " + (result.status ?? result.signal ?? "spawn error"));
  return result.stdout?.trim() ?? "";
}
const git = (...args) => cmd("git", args, { capture: true });
const root = git("rev-parse", "--show-toplevel");
process.chdir(root);
if (!Object.hasOwn(modes, mode)) throw new Error("Expected fast, build, e2e, pr or ready");
if (Number(process.versions.node.split(".")[0]) !== 24) throw new Error("Node.js 24 is required (same as CI).");
if (git("status", "--porcelain", "--untracked-files=all")) throw new Error("Commit your changes and clean untracked files before candidate validation.");
const branch = git("symbolic-ref", "--short", "HEAD");
if (mode === "ready") {
  const remote = git("remote", "get-url", "origin");
  if (!/^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)darothub\/orire(?:\.git)?\/?$/i.test(remote)) throw new Error("PR reporting requires the Orire GitHub origin.");
  cmd("gh", ["auth", "status", "--hostname", "github.com"]);
}
if (mode === "ready" && !/^(feat|fix|refactor|test|chore)\/.+/.test(branch)) throw new Error("PR creation requires a supported feature branch.");
const commit = git("rev-parse", "HEAD");
const tree = git("rev-parse", "HEAD^{tree}");
git("fetch", "origin", "refs/heads/main:refs/remotes/origin/main");
const base = git("rev-parse", "refs/remotes/origin/main");
git("merge-base", "--is-ancestor", base, commit);
const identity = { commit, base, tree, lockfileDigest: digest(readFileSync("package-lock.json")) };
const cached = mode === "ready" ? findLocalEvidence(root, identity) : { errors: ["Fresh run requested"] };
if (!cached.errors.length) {
  console.log("Reusing full local evidence for unchanged candidate.");
  publish(cached.report, cached.file);
  process.exit(0);
}
const baseline = JSON.parse(readFileSync("docs/releases/v4/legacy-exceptions.json", "utf8")).baseline;
const temp = mkdtempSync(join(tmpdir(), "orire-validation-"));
const checkout = join(temp, "candidate");
const fixed = join(temp, "baseline");
const previous = join(temp, "previous");
const reportDir = resolve(root, ".orire-validation", commit, new Date().toISOString().replaceAll(":", "-"));
mkdirSync(reportDir, { recursive: true, mode: 0o700 });
const created = [];
let container;
const report = { version: 1, commit, base, tree, lockfileDigest: createHash("sha256").update(readFileSync("package-lock.json")).digest("hex"), nodeMajor: 24, node: process.version, platform: process.platform, architecture: process.arch, startedAt: new Date().toISOString(), stages: [], browsers: [], passed: false, source: "local-untrusted" };
function worktree(path, revision) { git("worktree", "add", "--detach", path, revision); created.push(path); }
function sleep(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }
try {
  worktree(checkout, commit);
  if (modes[mode].includes("legacy")) { worktree(fixed, baseline); worktree(previous, base); }
  // No .env files copied from the working checkout, no provider credentials inherited.
  // Reject accidentally tracked Next environment files as well.
  const tracked = git("ls-tree", "-r", "--name-only", commit).split("\n");
  if (tracked.some(p => /(^|\/)\.env(?:\.|$)/.test(p) && !p.endsWith(".env.example"))) throw new Error("Tracked environment files are not permitted in isolated validation.");
  const env = {};
  for (const key of ["PATH", "HOME", "USER", "LOGNAME", "TMPDIR", "TMP", "TEMP", "LANG", "LC_ALL", "TERM", "SYSTEMROOT", "PLAYWRIGHT_BROWSERS_PATH"]) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  Object.assign(env, {
    CI: "true", NEXT_PUBLIC_PASSWORD_AUTH: "true", NEXT_PUBLIC_TURNSTILE_SITE_KEY: "",
    ORIRE_V4_ENABLED: "false", ORIRE_V4_ROLLOUT_MODE: "off", ORIRE_OCC_ENABLED: "false",
    ORIRE_ARCH_BASELINE: fixed, ORIRE_ARCH_PREVIOUS: previous, ORIRE_ARCH_PREVIOUS_SHA: base,
    ORIRE_VALIDATION_REPORT_DIR: reportDir,
    AUTH_SECRET: randomBytes(32).toString("hex"), AUTH_TRUST_HOST: "true",
    E2E_PORT: "3100",
  });
  const needsDb = modes[mode].some(stage => stage === "prepare-e2e" || stage === "build");
  if (needsDb) {
    const password = randomBytes(18).toString("hex");
    container = cmd("docker", ["run", "--detach", "--rm", "--publish", "127.0.0.1::5432", "--env", "POSTGRES_USER=postgres", "--env", "POSTGRES_PASSWORD=" + password, "--env", "POSTGRES_DB=orire_e2e_local", "postgres:16"], { capture: true });
    const port = cmd("docker", ["port", container, "5432/tcp"], { capture: true }).match(/^127\.0\.0\.1:(\d+)$/)?.[1];
    if (!port) throw new Error("Could not determine isolated PostgreSQL port");
    let ready = false;
    for (let attempt = 0; attempt < 60; attempt++) {
      const result = spawnSync("docker", ["exec", container, "pg_isready", "-U", "postgres", "-d", "orire_e2e_local"], { stdio: "ignore" });
      if (result.status === 0) { ready = true; break; }
      sleep(1000);
    }
    if (!ready) throw new Error("Disposable PostgreSQL did not become ready");
    env.DATABASE_URL = env.DIRECT_URL = "postgresql://postgres:" + password + "@127.0.0.1:" + port + "/orire_e2e_local?schema=public";
  } else {
    env.DATABASE_URL = env.DIRECT_URL = "postgresql://ci:ci@localhost:5432/ci?schema=public";
  }
  cmd("npm", ["ci"], { cwd: checkout, env });
  report.npm = cmd("npm", ["--version"], { capture: true, cwd: checkout, env });
  for (const stage of modes[mode]) {
    try { cmd("node", ["scripts/validation/run.mjs", stage], { cwd: checkout, env }); }
    finally {
      const stagePath = join(reportDir, stage + ".json");
      if (existsSync(stagePath)) report.stages.push(JSON.parse(readFileSync(stagePath, "utf8")));
    }
  }
  if (modes[mode].includes("full")) report.browsers = browserTiers.map(tier => readBrowserReport(reportDir, tier));
  report.passed = true;
  if (["pr", "ready"].includes(mode)) {
    const errors = evidenceErrors(report, commit, base, tree);
    if (errors.length) throw new Error(errors.join("; "));
  }
  if (git("rev-parse", "HEAD") !== commit || git("status", "--porcelain", "--untracked-files=all")) throw new Error("Working checkout changed during validation.");
  git("fetch", "origin", "refs/heads/main:refs/remotes/origin/main");
  if (git("rev-parse", "refs/remotes/origin/main") !== base) throw new Error("main changed during validation; rebase and run again.");
} catch (error) {
  report.passed = false;
  console.error(error.message);
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(reportDir, "evidence.json"), JSON.stringify(report, null, 2), { mode: 0o600 });
  if (container) spawnSync("docker", ["rm", "-f", container], { stdio: "ignore" });
  for (const path of created.reverse()) {
    try { git("worktree", "remove", "--force", path); } catch { console.error("Remove temporary worktree manually:", path); }
  }
  if (!created.some(path => existsSync(path))) rmSync(temp, { recursive: true, force: true });
  console.log("Validation evidence:", reportDir);
}
if (report.passed && mode === "ready") publish(report, join(reportDir, "evidence.json"));

function publish(report, evidenceFile) {
  const verified = findLocalEvidence(root, identity, evidenceFile);
  if (verified.errors.length) throw new Error(verified.errors.join("; "));
  // This is a developer-side gate, not trusted remote attestation.
  // GitHub CI still verifies independently until a restricted reporter is provisioned.
  if (git("rev-parse", "HEAD") !== commit || git("status", "--porcelain", "--untracked-files=all")) throw new Error("Candidate changed before push.");
  git("fetch", "origin", "refs/heads/main:refs/remotes/origin/main");
  if (git("rev-parse", "refs/remotes/origin/main") !== base) throw new Error("main advanced before push; revalidate.");
  cmd("git", ["push", "-u", "origin", commit + ":refs/heads/" + branch], { env: { ...process.env, ORIRE_VALIDATED_REPORT: evidenceFile } });
  // Advisory status only: a developer credential is NOT a trusted validator.
  cmd("gh", ["api", "--method", "POST", "repos/darothub/orire/statuses/" + commit, "-f", "state=success", "-f", "context=orire/local-evidence", "-f", "description=Local checks passed; base " + base]);
  const body = ["Local validation passed (developer-provided evidence; independent CI still required).", "", "Candidate: " + commit, "Base: " + base, "Tree: " + tree, "", ...report.stages.map(s => "- " + s.stage + ": passed"), "", ...report.browsers.map(b => "- " + b.tier + ": " + b.passed + " passed, " + b.skipped + " skipped, 0 failed, 0 flaky")].join("\n");
  cmd("gh", ["pr", "create", "--base", "main", "--head", branch, "--title", git("log", "-1", "--format=%s", commit), "--body", body]);
}
