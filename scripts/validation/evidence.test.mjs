import { test } from "node:test";
import assert from "node:assert/strict";
import { evidenceErrors, requiredStages, browserTiers } from "./evidence.mjs";
import { validateDatabase, checkDb } from "./run.mjs";

const commit = "a".repeat(40), base = "b".repeat(40), tree = "c".repeat(40);
const valid = () => ({ version: 1, commit, base, tree, nodeMajor: 24, passed: true, stages: requiredStages.map(stage => ({ stage, passed: true })), browsers: browserTiers.map(tier => ({ tier, passed: 1, failed: 0, flaky: 0, skipped: 0, digest: "d".repeat(64) })) });
test("complete local evidence matches exact head, base and tree", () => assert.deepEqual(evidenceErrors(valid(), commit, base, tree), []));
test("missing, stale, failed or incomplete evidence never passes", () => {
  for (const value of [null, {}, { ...valid(), base: commit }, { ...valid(), tree: base }, { ...valid(), passed: false }, { ...valid(), stages: [] }, { ...valid(), browsers: [] }]) assert.notEqual(evidenceErrors(value, commit, base, tree).length, 0);
});
test("skipped, failed and flaky E2E cannot qualify", () => {
  for (const changes of [{ passed: 0 }, { failed: 1 }, { flaky: 1 }]) {
    const value = valid(); Object.assign(value.browsers[0], changes);
    assert.notEqual(evidenceErrors(value, commit, base, tree).length, 0);
  }
});
test("migration guard rejects remote or non-disposable databases", () => {
  for (const url of ["", "postgres://prod.example.com/orire_e2e", "postgres://localhost/orire", "postgres://localhost/orire_e2e?host=prod"]) assert.throws(() => validateDatabase(url));
  assert.equal(validateDatabase("postgresql://localhost/orire_e2e_ci?schema=public"), "postgresql://localhost/orire_e2e_ci?schema=public");
});

test("database guard requires two explicit identical disposable URLs", () => {
  const url = "postgresql://localhost/orire_e2e_ci?schema=public";
  assert.doesNotThrow(() => checkDb({ DATABASE_URL: url, DIRECT_URL: url }));
  for (const env of [{}, { DATABASE_URL: url }, { DIRECT_URL: url }, { DATABASE_URL: url, DIRECT_URL: "postgresql://localhost/orire_e2e_other" }, { DATABASE_URL: url, DIRECT_URL: "postgresql://prod.example.com/orire_e2e_ci" }]) assert.throws(() => checkDb(env));
});
