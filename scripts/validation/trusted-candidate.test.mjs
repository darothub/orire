import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { createCandidateResolver, canonicalRepository, policyPaths } from "./trusted-candidate.mjs";

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "orire-candidate-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = join(dir, "source"), mirror = join(dir, "mirror");
  mkdirSync(source);
  const git = (...args) => execFileSync("git", ["-C", source, ...args], { stdio: ["ignore", "pipe", "pipe"] });
  git("init", "-b", "main");
  git("config", "user.name", "Validation test");
  git("config", "user.email", "test@example.invalid");
  git("config", "commit.gpgsign", "false");
  writeFileSync(join(source, "package-lock.json"), "{}");
  writeFileSync(join(source, "README.md"), "base");
  git("add", "."); git("commit", "-m", "base");
  const base = git("rev-parse", "HEAD").toString().trim();
  const policy = createHash("sha256").update(git("ls-tree", "-r", "-z", base, "--", ...policyPaths)).digest("hex");
  git("checkout", "-b", "feat/example");
  writeFileSync(join(source, "README.md"), "candidate");
  git("commit", "-am", "candidate");
  const head = () => git("rev-parse", "HEAD").toString().trim();
  execFileSync("git", ["init", "--bare", mirror], { stdio: "ignore" });
  // Redirect only the fixed canonical URL to a local real Git fixture.
  const calls = [];
  const invoke = (_program, args, opts) => {
    calls.push(args);
    return execFileSync("git", args.map(x => x === canonicalRepository ? source : x), { ...opts, stdio: ["ignore", "pipe", "pipe"] });
  };
  const resolve = createCandidateResolver({ mirror, approvedPolicyDigest: policy, git: invoke });
  return { source, git, head, base, policy, calls, resolve };
}
test("real git fetch binds head, base, tree and policy digest", async t => {
  const f = fixture(t);
  const result = await f.resolve({ branch: "feat/example", commit: f.head() });
  assert.equal(result.base, f.base);
  assert.equal(result.commit, f.head());
  assert.equal(result.tree, f.git("rev-parse", "HEAD^{tree}").toString().trim());
  assert.equal(result.policyDigest, f.policy);
  assert.equal(result.lockfileDigest, createHash("sha256").update("{}").digest("hex"));
  assert.ok(f.calls.some(args => args.includes(canonicalRepository)));
});
test("moved remote, invalid refs and stale main are rejected", async t => {
  const f = fixture(t);
  await assert.rejects(f.resolve({ branch: "feat/example", commit: f.base }));
  await assert.rejects(f.resolve({ branch: "main", commit: f.base }));
  const candidate = f.head();
  f.git("checkout", "main");
  f.git("commit", "--allow-empty", "-m", "advance main");
  await assert.rejects(f.resolve({ branch: "feat/example", commit: candidate }));
});
test("candidate policy changes cannot reuse approved policy", async t => {
  const f = fixture(t);
  writeFileSync(join(f.source, "package-lock.json"), '{"changed":true}');
  f.git("commit", "-am", "change policy");
  await assert.rejects(f.resolve({ branch: "feat/example", commit: f.head() }), /policy/);
});
