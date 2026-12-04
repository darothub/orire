import { spawnSync } from "node:child_process";
import { mkdirSync, cpSync, existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export const rollout = ["off", "beta", "public"];
export const tiers = {
  "ai-off": ["e2e/v4-occ-authorization.spec.ts", "e2e/career-data.spec.ts"],
  copilot: ["e2e/v4-copilot.spec.ts", "e2e/v4-occ-resources.spec.ts", "e2e/v4-occ-authorization.spec.ts", "e2e/occ-legacy-api.spec.ts", "e2e/career-data.spec.ts"],
};
export function validateDatabase(value) {
  const url = new URL(value ?? "");
  if (!["postgres:", "postgresql:"].includes(url.protocol) ||
      !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
      !/^\/orire_e2e(?:_[a-z0-9_]+)?$/.test(url.pathname) ||
      [...url.searchParams.keys()].some(key => !["schema", "connection_limit", "pool_timeout", "connect_timeout"].includes(key))) {
    throw new Error("Validation requires a disposable loopback orire_e2e database.");
  }
  return value;
}

const reportDir = process.env.ORIRE_VALIDATION_REPORT_DIR;
function run(command, args, extra = {}) {
  console.log(">", command, ...args);
  const result = spawnSync(command, args, { stdio: "inherit", env: { ...process.env, ...extra } });
  if (result.error || result.status !== 0) throw new Error(command + " failed (" + (result.status ?? result.signal ?? "spawn error") + ")");
}
const npm = (...args) => run("npm", args);
const npx = (...args) => run("npx", ["--no-install", ...args]);
function browser(label, args, flags) {
  const env = { ORIRE_V4_ENABLED: "false", ORIRE_V4_ROLLOUT_MODE: "off", ORIRE_V4_BETA_EMAILS: "", ORIRE_OCC_ENABLED: "false", ORIRE_OCC_BETA_EMAILS: "", E2E_PREBUILT: "1", ...flags };
  const out = reportDir ? resolve(reportDir, label) : null;
  if (out) {
    mkdirSync(out, { recursive: true, mode: 0o700 });
    env.PLAYWRIGHT_JSON_OUTPUT_FILE = resolve(out, "results.json");
    env.PLAYWRIGHT_HTML_OUTPUT_DIR = resolve(out, "html");
  }
  try {
    run("npx", ["--no-install", "playwright", "test", ...args, ...(out ? ["--reporter=list,json,html"] : [])], env);
  } finally {
    if (out && existsSync("test-results")) cpSync("test-results", resolve(out, "attachments"), { recursive: true });
  }
}
function checkDb() {
  const url = validateDatabase(process.env.DATABASE_URL);
  if (validateDatabase(process.env.DIRECT_URL) !== url) throw new Error("DATABASE_URL and DIRECT_URL must match.");
}
export function execute(stage) {
  switch (stage) {
    case "static": npm("run", "lint"); npm("run", "architecture:test"); npm("run", "architecture:check"); npm("run", "validation:test"); break;
    case "legacy": npm("run", "architecture:legacy"); break;
    case "types-unit": npx("next", "typegen"); npx("tsc", "--noEmit"); npm("test"); break;
    case "build": checkDb(); npm("run", "build"); break;
    case "migrate": checkDb(); npx("prisma", "migrate", "deploy"); break;
    case "browser-install": npx("playwright", "install", "chromium"); break;
    case "browser-verify": run("node", ["-e", 'require("@playwright/test").chromium.launch({headless:true}).then(b=>b.close()).catch(e=>{console.error(e);process.exit(1)})']); break;
    case "prepare-e2e": execute("migrate"); execute("browser-install"); execute("browser-verify"); break;
    case "rollout": checkDb(); for (const mode of rollout) browser("rollout-" + mode, ["e2e/v4-rollout.spec.ts", "e2e/v4-occ-retirement.spec.ts", "--project=chromium"], { ORIRE_V4_ENABLED: "true", ORIRE_V4_ROLLOUT_MODE: mode, ORIRE_V4_BETA_EMAILS: "v4-beta-ci@orire.test", ORIRE_OCC_ENABLED: "true", ORIRE_OCC_BETA_EMAILS: "occ-beta-ci@orire.test" }); break;
    case "ai-off": checkDb(); browser(stage, [...tiers[stage], "--project=chromium"], { ORIRE_V4_ENABLED: "true", ORIRE_V4_ROLLOUT_MODE: "public" }); break;
    case "copilot": checkDb(); browser(stage, [...tiers[stage], "--project=chromium"], { ORIRE_V4_ENABLED: "true", ORIRE_V4_ROLLOUT_MODE: "public", ORIRE_OCC_ENABLED: "true", ORIRE_OCC_BETA_EMAILS: "occ-beta-ci@orire.test" }); break;
    case "full": checkDb(); browser(stage, [], {}); break;
    case "smoke": checkDb(); browser(stage, ["--grep", "@smoke"], {}); break;
    default: throw new Error("Unknown validation stage: " + stage);
  }
}
if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const stage = process.argv[2];
  const startedAt = new Date().toISOString();
  let passed = false;
  try { execute(stage); passed = true; } catch (error) { console.error(error.message); process.exitCode = 1; }
  finally {
    if (reportDir && /^[a-z-]+$/.test(stage ?? "")) {
      mkdirSync(reportDir, { recursive: true, mode: 0o700 });
      writeFileSync(resolve(reportDir, stage + ".json"), JSON.stringify({ stage, startedAt, finishedAt: new Date().toISOString(), passed }, null, 2), { mode: 0o600 });
    }
  }
}
