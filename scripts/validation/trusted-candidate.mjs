import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { isAbsolute } from "node:path";

export const canonicalRepository = "https://github.com/darothub/orire.git";
export const policyPaths = [".github", ".githooks", "scripts", "e2e", "src/ci", "package.json", "package-lock.json", "playwright.config.ts", "vitest.config.ts", "eslint.config.mjs", "tsconfig.json", "next.config.ts", "docs/releases/v4/legacy-exceptions.json"];
const sha = /^[a-f0-9]{40}$/;
const digest = bytes => createHash("sha256").update(bytes).digest("hex");

// mirror must be a controller-owned bare repository, not a developer checkout.
// No candidate hooks, submodules, filters or code are executed here.
export function createCandidateResolver({ mirror, approvedPolicyDigest, git = execFileSync }) {
  if (!isAbsolute(mirror ?? "") || !/^[a-f0-9]{64}$/.test(approvedPolicyDigest ?? "")) throw new Error("Protected mirror and approved policy digest required");
  const env = { PATH: "/usr/bin:/bin", HOME: "/nonexistent", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_TERMINAL_PROMPT: "0" };
  const run = (...args) => git("/usr/bin/git", ["--git-dir=" + mirror, "-c", "core.hooksPath=/dev/null", ...args], { env, timeout: 120000, maxBuffer: 16 * 1024 * 1024 });
  const str = (...args) => run(...args).toString("utf8").trim();
  return async ({ branch, commit }) => {
    if (!sha.test(commit ?? "") || !/^(feat|fix|refactor|test|chore)\/[a-zA-Z0-9._/-]+$/.test(branch ?? "")) throw new Error("Invalid candidate ref");
    str("check-ref-format", "refs/heads/" + branch);
    if (str("rev-parse", "--is-bare-repository") !== "true") throw new Error("Expected controller-owned bare mirror");
    run("fetch", "--no-tags", "--no-recurse-submodules", canonicalRepository, "+refs/heads/main:refs/orire/main", "+refs/heads/" + branch + ":refs/orire/candidate");
    const head = str("rev-parse", "refs/orire/candidate^{commit}");
    const base = str("rev-parse", "refs/orire/main^{commit}");
    if (head !== commit || !sha.test(base)) throw new Error("Remote candidate moved");
    run("merge-base", "--is-ancestor", base, head);
    const tree = str("rev-parse", head + "^{tree}");
    const policyDigest = digest(run("ls-tree", "-r", "-z", base, "--", ...policyPaths));
    const candidatePolicy = digest(run("ls-tree", "-r", "-z", head, "--", ...policyPaths));
    if (policyDigest !== approvedPolicyDigest || candidatePolicy !== policyDigest) throw new Error("Unapproved validation policy");
    const lockfileDigest = digest(run("show", head + ":package-lock.json"));
    return { commit: head, base, tree, lockfileDigest, policyDigest, samePolicy: true, sameTree: true, sameRepo: true };
  };
}
