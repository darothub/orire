import { readFileSync, lstatSync, realpathSync, mkdirSync, rmdirSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { createCandidateResolver } from "./trusted-candidate.mjs";
import { createVmDriver } from "./trusted-vm-driver.mjs";
import { createIsolatedWorker } from "./trusted-worker.mjs";
import { createAppReporter } from "./trusted-github-reporter.mjs";
import { validateCandidate } from "./trusted-controller.mjs";

// Deploy this CLI and all imports from independently reviewed, protected code.
// Never execute it from a candidate checkout. Operator-only CLI; no HTTP API.
function protectedFile(path) {
  if (!isAbsolute(path ?? "") || realpathSync(path) !== path) throw new Error("Absolute nonsymlink configuration path required");
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.uid !== process.getuid() || (stat.mode & 0o077)) throw new Error("Configuration or key must be owned by controller with mode 0600");
  return readFileSync(path, "utf8");
}
const [configPath, branch, commit, ...extra] = process.argv.slice(2);
try {
  if (extra.length || !branch || !commit || process.platform !== "linux" || process.getuid() === 0 || Number(process.versions.node.split(".")[0]) !== 24) throw new Error("Use unprivileged Linux Node 24: trusted-service.mjs CONFIG BRANCH COMMIT");
  const config = JSON.parse(protectedFile(configPath));
  const lockRoot = config.lockRoot;
  if (!isAbsolute(lockRoot ?? "") || realpathSync(lockRoot) !== lockRoot) throw new Error("Protected lock directory required");
  const lockStat = lstatSync(lockRoot);
  if (!lockStat.isDirectory() || lockStat.uid !== process.getuid() || (lockStat.mode & 0o077)) throw new Error("Lock directory must be controller-owned mode 0700");
  const resolveCandidate = createCandidateResolver({ mirror: config.mirror, approvedPolicyDigest: config.policyDigest });
  const driver = createVmDriver({ supervisor: config.supervisor, imageDigest: config.imageDigest });
  const reporter = createAppReporter({ appId: config.appId, installationId: config.installationId, repositoryId: config.repositoryId, appPrivateKey: protectedFile(config.appKeyPath) });
  const result = await validateCandidate({ branch, commit }, {
    resolveCandidate, executeIsolated: createIsolatedWorker(driver), reporter,
    signingKey: protectedFile(config.signingKeyPath), runnerId: config.runnerId, appId: config.appId,
    // Serialize all jobs because the protected mirror has shared refs.
    // An abandoned lease blocks new jobs until an operator verifies cleanup.
    withLease: async (_head, run) => {
      const lease = join(lockRoot, "active");
      mkdirSync(lease, { mode: 0o700 });
      const result = await run();
      // On any failure retain the lease for operator inspection; do not start
      // a second guest while the previous cleanup may be uncertain.
      rmdirSync(lease);
      return result;
    },
  });
  console.log(JSON.stringify({ checkId: result.check.id, runId: result.runId }));
} catch {
  console.error("Trusted execution unavailable or unsuccessful; use independent hosted validation. Inspect protected operator diagnostics.");
  process.exitCode = 1;
}
