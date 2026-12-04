import { appendFileSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export const stagesByJob = {
  checks: ["static", "legacy", "types-unit"],
  e2e: ["migrate", "browser-install", "browser-verify", "build", "rollout", "ai-off", "copilot", "full"],
};
export const tiers = ["rollout-off", "rollout-beta", "rollout-public", "ai-off", "copilot", "full"];
const hints = {
  dependency: "Inspect npm installation and lockfile output. Check registry availability and lifecycle scripts.",
  lint: "Fix the reported ESLint rule and source location; rerun lint.",
  architecture: "Inspect the architectural boundary or legacy-dependency violation.",
  typecheck: "Inspect TypeScript diagnostics and generated route types.",
  unit: "Inspect the failed unit test and assertion in the original job log.",
  database: "Inspect disposable PostgreSQL readiness, Prisma migrations and transaction conflicts.",
  browser: "Inspect Chromium installation, launch or browser termination.",
  build: "Inspect Next.js compilation and build diagnostics.",
  timeout: "Inspect the trace, awaited condition and resource contention; do not blindly increase timeouts.",
  assertion: "Inspect the failing assertion, expected/actual state and trace.",
  flaky: "Inspect all attempts, including the initial failure. A passing retry does not qualify.",
  unknown: "Inspect the original job log and available artifacts; do not assume a root cause.",
};
export function classifyError(message) {
  const text = typeof message === "string" ? message.slice(0, 20000) : "";
  if (/P20(?:02|03|24|34)|PrismaClient|ECONNREFUSED.*5432|database.*(?:connection|transaction)/i.test(text)) return "database";
  if (/browser.*(?:closed|crash|launch)|executable doesn't exist|Target page.*closed/i.test(text)) return "browser";
  if (/TimeoutError|timed?\s*out|timeout.*exceeded/i.test(text)) return "timeout";
  if (/expect\(|assertion|Expected:|Received:/i.test(text)) return "assertion";
  return "unknown";
}
function commandCategory(command, stage) {
  const args = Array.isArray(command?.args) ? command.args : [];
  if (command?.command === "npm" && args[0] === "run" && args[1] === "lint") return "lint";
  if (args.some(a => typeof a === "string" && /^architecture:/.test(a))) return "architecture";
  if (args.includes("tsc") || args.includes("typegen")) return "typecheck";
  if (args.includes("test") && command?.command === "npm" || args.includes("validation:test")) return "unit";
  if (stage === "migrate") return "database";
  if (stage === "build") return "build";
  if (stage.startsWith("browser-")) return "browser";
  return "unknown";
}
function safeLocation(spec, suite) {
  const file = typeof spec.file === "string" ? spec.file : suite.file;
  const line = spec.line ?? suite.line;
  return typeof file === "string" && /^e2e\/[a-zA-Z0-9_./-]+\.spec\.ts$/.test(file) && !file.split("/").includes("..") && Number.isSafeInteger(line) && line > 0
    ? file + ":" + line : "See browser report";
}
const count = n => Number.isSafeInteger(n) && n >= 0 ? n : null;
const status = (value) => ["success", "failure", "cancelled", "skipped"].includes(value) ? value : "unavailable";
export function browserDetails(report) {
  const stats = report?.stats;
  if (!stats || [stats.expected, stats.unexpected, stats.flaky, stats.skipped].some(n => count(n) === null)) return null;
  const failures = [];
  let visited = 0;
  const walk = (suite, depth = 0) => {
    if (!suite || depth > 30 || ++visited > 10000) return;
    for (const spec of Array.isArray(suite.specs) ? suite.specs : []) {
      for (const test of Array.isArray(spec.tests) ? spec.tests : []) {
        if (!["unexpected", "flaky"].includes(test.status) || failures.length >= 20) continue;
        const results = Array.isArray(test.results) ? test.results : [];
        const failed = results.filter(r => ["failed", "timedOut", "interrupted"].includes(r.status));
        const errors = failed.flatMap(r => Array.isArray(r.errors) ? r.errors : r.error ? [r.error] : []);
        const category = test.status === "flaky" ? "flaky" : failed.some(r => r.status === "timedOut") ? "timeout" : errors.map(e => classifyError(e?.message)).find(c => c !== "unknown") ?? "unknown";
        failures.push({ location: safeLocation(spec, suite), category, project: ["chromium", "mobile"].includes(test.projectName) ? test.projectName : "other", attempts: results.length });
      }
    }
    for (const child of Array.isArray(suite.suites) ? suite.suites : []) walk(child, depth + 1);
  };
  for (const suite of Array.isArray(report.suites) ? report.suites : []) walk(suite);
  return { passed: stats.expected, failed: stats.unexpected, flaky: stats.flaky, skipped: stats.skipped, failures };
}
export function readReport(file) {
  try {
    if (!statSync(file).isFile() || statSync(file).size > 32 * 1024 * 1024) return null;
    return JSON.parse(readFileSync(file, "utf8"));
  } catch { return null; }
}
export function summarize({ job, root, outcome, install, read = readReport }) {
  if (!Object.hasOwn(stagesByJob, job)) throw new Error("Unknown diagnostic job");
  const lines = ["## " + (job === "checks" ? "Code quality" : "Browser validation") + " — " + status(outcome), "", "| Stage | Result | Diagnostic |", "| --- | --- | --- |"];
  lines.push("| Dependency installation | " + status(install) + " | " + (install === "failure" ? hints.dependency : "—") + " |");
  for (const stage of stagesByJob[job]) {
    const report = read(join(root, stage + ".json"));
    if (!report || report.stage !== stage || typeof report.passed !== "boolean") {
      lines.push("| " + stage + " | No report | Not reached, interrupted, or report unavailable; inspect job steps. |");
      continue;
    }
    const commands = Array.isArray(report.commands) ? report.commands : [];
    const failed = commands.find(c => c.exitCode !== 0 || c.signal !== null);
    const category = commandCategory(failed, stage);
    lines.push("| " + stage + " | " + (report.passed && !failed ? "Passed" : "Failed") + " | " + (report.passed && !failed ? "—" : hints[category]) + " |");
  }
  if (job === "e2e") {
    lines.push("", "### Browser tiers", "", "| Tier | Passed | Failed | Flaky | Skipped |", "| --- | ---: | ---: | ---: | ---: |");
    const details = [];
    for (const tier of tiers) {
      const result = browserDetails(read(join(root, tier, "results.json")));
      if (!result) { lines.push("| " + tier + " | — | — | — | — |"); continue; }
      lines.push("| " + tier + " | " + [result.passed, result.failed, result.flaky, result.skipped].join(" | ") + " |");
      if (result.failed || result.flaky) details.push({ tier, ...result });
    }
    for (const entry of details) {
      lines.push("", "### " + entry.tier + " failures");
      for (const f of entry.failures) lines.push("- " + f.location + " (" + f.project + ", " + f.attempts + " attempts): **" + f.category + "** — " + hints[f.category]);
      if (entry.failed + entry.flaky > entry.failures.length) lines.push("- Additional failures or missing details: inspect the full Playwright report.");
    }
    lines.push("", "Artifacts: **playwright-report** and **occ-visual-evidence** where produced. Open the run's Artifacts section for HTML reports, traces and screenshots.");
  }
  lines.push("", "Diagnostics are advisory. Original job conclusions and the mandatory integration gate remain authoritative. Missing reports never establish success.");
  return lines.join("\n") + "\n";
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [job, root] = process.argv.slice(2);
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summarize({ job, root, outcome: process.env.DIAGNOSTIC_JOB_STATUS, install: process.env.DIAGNOSTIC_INSTALL_STATUS }));
  } catch {
    console.error("Diagnostic summary unavailable; inspect original job logs.");
    process.exitCode = 1;
  }
}
