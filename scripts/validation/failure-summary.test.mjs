import { test } from "node:test";
import assert from "node:assert/strict";
import { browserDetails, classifyError, summarize } from "./failure-summary.mjs";

const report = (status, message) => ({
  stats: { expected: 2, unexpected: status === "unexpected" ? 1 : 0, flaky: status === "flaky" ? 1 : 0, skipped: 1 },
  suites: [{ file: "e2e/example.spec.ts", specs: [{ line: 42, tests: [{ status, projectName: "chromium", results: [{ status: "failed", errors: [{ message }] }] }] }] }],
});
test("classifies known failure signatures without copying error text", () => {
  assert.equal(classifyError("Prisma P2034 transaction"), "database");
  assert.equal(classifyError("TimeoutError"), "timeout");
  assert.equal(classifyError("expect(locator)"), "assertion");
  assert.equal(classifyError("browser has been closed"), "browser");
  assert.equal(classifyError("unrecognized"), "unknown");
});
test("reports failing locations and retry flakes", () => {
  assert.deepEqual(browserDetails(report("unexpected", "TimeoutError")).failures, [{ location: "e2e/example.spec.ts:42", category: "timeout", project: "chromium", attempts: 1 }]);
  assert.equal(browserDetails(report("flaky", "expect(x)")).failures[0].category, "flaky");
});
test("untrusted error, title, path and project text is not published", () => {
  const raw = report("unexpected", "secret-token-123 <script>");
  raw.suites[0].file = "../../secret-token-123.spec.ts";
  raw.suites[0].specs[0].tests[0].projectName = "secret-token-123";
  const summary = summarize({ job: "e2e", root: "/tmp/reports", outcome: "failure", install: "success", read: p => p.endsWith("/full/results.json") ? raw : null });
  assert.ok(!summary.includes("secret-token-123"));
  assert.ok(summary.includes("See browser report"));
  assert.ok(summary.includes("No report"));
});
test("lint failure and missing evidence remain distinguishable", () => {
  const summary = summarize({ job: "checks", root: "/tmp/reports", outcome: "failure", install: "success", read: p => p.endsWith("/static.json") ? { stage: "static", passed: false, commands: [{ command: "npm", args: ["run", "lint"], exitCode: 1, signal: null }] } : null });
  assert.match(summary, /static \| Failed.*ESLint/);
  assert.match(summary, /types-unit \| No report/);
});
test("malformed stats never become passing evidence", () => {
  for (const value of [null, {}, { stats: { expected: -1, unexpected: 0, flaky: 0, skipped: 0 } }]) assert.equal(browserDetails(value), null);
});
