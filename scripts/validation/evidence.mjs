import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export const requiredStages = ["static", "legacy", "types-unit", "prepare-e2e", "build", "rollout", "ai-off", "copilot", "full"];
export const browserTiers = ["rollout-off", "rollout-beta", "rollout-public", "ai-off", "copilot", "full"];
export const sha = /^[0-9a-f]{40}$/;
export function evidenceErrors(report, candidate, base, tree) {
  if (!report || typeof report !== "object") return ["Missing evidence"];
  const errors = [];
  if (report.version !== 1 || !sha.test(candidate) || !sha.test(base) || !sha.test(tree) ||
      report.commit !== candidate || report.base !== base || report.tree !== tree) errors.push("Stale or invalid candidate identity");
  if (report.nodeMajor !== 24 || report.passed !== true) errors.push("Validation did not complete successfully");
  if (!Array.isArray(report.stages) || report.stages.length !== requiredStages.length ||
      requiredStages.some((stage, i) => report.stages[i]?.stage !== stage || report.stages[i]?.passed !== true)) errors.push("Missing or failed mandatory validation stage");
  if (!Array.isArray(report.browsers) || report.browsers.length !== browserTiers.length ||
      browserTiers.some((tier, i) => {
        const entry = report.browsers[i];
        return entry?.tier !== tier || !Number.isSafeInteger(entry.passed) || entry.passed < 1 ||
          entry.failed !== 0 || entry.flaky !== 0 || !Number.isSafeInteger(entry.skipped) || entry.skipped < 0 ||
          !/^[a-f0-9]{64}$/.test(entry.digest ?? "");
      })) errors.push("Missing, failed, flaky or empty E2E tier");
  return errors;
}
export function readBrowserReport(root, tier) {
  const bytes = readFileSync(root + "/" + tier + "/results.json");
  const { stats } = JSON.parse(bytes);
  return { tier, passed: stats.expected, failed: stats.unexpected, flaky: stats.flaky, skipped: stats.skipped, digest: createHash("sha256").update(bytes).digest("hex") };
}
