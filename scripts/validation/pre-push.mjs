import { readFileSync } from "node:fs";
// Optional convenience hook; GitHub rulesets are the actual security boundary.
// No Docker, browser install or local evidence required.
const lines = readFileSync(0, "utf8").trim().split("\n").filter(Boolean);
if (lines.some(line => line.split(/\s+/)[2] === "refs/heads/main")) {
  console.error("Orire: submit changes through a pull request, not a direct main push.");
  process.exitCode = 1;
}
