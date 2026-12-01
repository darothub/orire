import { checkArchitecture } from "./lib/architecture.mjs";
const violations = checkArchitecture(process.cwd());
if (violations.length) {
  console.error(violations.join("\n"));
  process.exitCode = 1;
} else {
  console.log("Architecture boundary check passed (governed modules).");
}
