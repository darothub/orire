import { requiredStages, browserTiers } from "./evidence.mjs";

// Host-side adapter. The VM driver is independently provisioned, not supplied
// by the candidate. It must enforce no host mounts, no host Docker socket,
// no controller network access, no secrets and a disposable guest disk.
export function createIsolatedWorker(driver) {
  for (const method of ["create", "prepare", "runStage", "readBrowserSummary", "destroy"]) {
    if (typeof driver?.[method] !== "function") throw new Error("Missing VM driver: " + method);
  }
  return async function executeIsolated(identity, plan) {
    if (!identity?.sameRepo || !identity.sameTree || !identity.samePolicy ||
        JSON.stringify(plan?.requiredStages) !== JSON.stringify(requiredStages) ||
        JSON.stringify(plan?.browserTiers) !== JSON.stringify(browserTiers)) throw new Error("Invalid worker policy");
    let vm, destroyed = false;
    const stages = [], browsers = [];
    let nodeMajor, passed = false;
    try {
      vm = await driver.create({ cpu: 4, memoryMiB: 8192, diskMiB: 40960, timeoutMs: 7200000 });
      const ready = await driver.prepare(vm, { commit: identity.commit, base: identity.base, tree: identity.tree, lockfileDigest: identity.lockfileDigest, policyDigest: identity.policyDigest });
      if (ready?.commit !== identity.commit || ready.base !== identity.base || ready.tree !== identity.tree ||
          ready.lockfileDigest !== identity.lockfileDigest || ready.policyDigest !== identity.policyDigest || ready.nodeMajor !== 24) throw new Error("Guest identity mismatch");
      nodeMajor = ready.nodeMajor;
      for (const stage of requiredStages) {
        const outcome = await driver.runStage(vm, stage);
        // Outer driver must capture actual process exit independently of
        // guest report files. A report alone cannot establish success.
        if (outcome?.exitCode !== 0 || outcome.signal !== null ||
            outcome.report?.stage !== stage || outcome.report.passed !== true ||
            !Array.isArray(outcome.report.commands) || !outcome.report.commands.length ||
            outcome.report.commands.some(c => c.exitCode !== 0 || c.signal !== null)) throw new Error("Worker stage failed: " + stage);
        stages.push(outcome.report);
      }
      for (const tier of browserTiers) {
        const summary = await driver.readBrowserSummary(vm, tier);
        if (summary?.tier !== tier || !Number.isSafeInteger(summary.passed) || summary.passed < 1 ||
            summary.failed !== 0 || summary.flaky !== 0 || !Number.isSafeInteger(summary.skipped) ||
            summary.skipped < 0 || !/^[a-f0-9]{64}$/.test(summary.digest ?? "")) throw new Error("Invalid browser result: " + tier);
        browsers.push(summary);
      }
      passed = true;
    } finally {
      if (vm !== undefined) destroyed = (await driver.destroy(vm)) === true;
    }
    if (!destroyed) throw new Error("Disposable VM cleanup not confirmed");
    return { passed, destroyed, nodeMajor, stages, browsers };
  };
}
