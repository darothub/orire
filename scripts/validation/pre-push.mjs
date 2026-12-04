import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { findLocalEvidence, digest } from "./reuse.mjs";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
try {
  const root = git("rev-parse", "--show-toplevel");
  process.chdir(root);
  const remote = process.argv[2];
  if (remote !== "origin") throw new Error("Orire validation supports pushes to origin only.");
  const lines = readFileSync(0, "utf8").trim().split("\n").filter(Boolean);
  if (lines.length !== 1) throw new Error("Push exactly one validated feature branch at a time.");
  const [localRef, commit, remoteRef] = lines[0].split(/\s+/);
  if (!/^refs\/heads\/(feat|fix|refactor|test|chore)\/.+/.test(remoteRef) ||
      !/^[a-f0-9]{40}$/.test(commit) || /^0+$/.test(commit)) throw new Error("Use a feature branch; direct main pushes, tags and deletions are not handled by this hook.");
  if (git("rev-parse", "HEAD") !== commit || git("status", "--porcelain", "--untracked-files=all")) throw new Error("Push the exact clean, checked-out candidate.");
  const remoteMain = git("ls-remote", "origin", "refs/heads/main").split(/\s+/)[0];
  const identity = { commit, base: remoteMain, tree: git("rev-parse", commit + "^{tree}"), lockfileDigest: digest(readFileSync("package-lock.json")) };
  const result = findLocalEvidence(root, identity, process.env.ORIRE_VALIDATED_REPORT);
  if (result.errors.length) throw new Error(result.errors.join("; ") + ". Run npm run validate:pr or npm run pr:ready.");
  console.log("Orire: complete local evidence matched " + commit.slice(0, 7) + " (" + localRef + "). No repeated tests. Hosted CI remains authoritative.");
} catch (error) {
  console.error("Orire pre-push: " + error.message);
  process.exitCode = 1;
}
