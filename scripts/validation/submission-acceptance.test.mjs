import { test } from "node:test";
import assert from "node:assert/strict";
import { submitValidated } from "./pr-ready.mjs";
const identity = { head: "a".repeat(40), base: "b".repeat(40), branch: "feat/example" };
const run = { id: 10, run_attempt: 1 };
function fixture({ validations = [run, run], staleAt = 0, existing = [] } = {}) {
  let checks = 0, reads = 0, creates = 0;
  const args = {
    identity,
    validate: async () => {
      const value = validations[reads++];
      if (value instanceof Error) throw value;
      return value;
    },
    assertCurrent: async () => { if (++checks === staleAt) throw new Error("Candidate or main changed"); },
    findExisting: async () => existing,
    create: async () => { creates++; },
  };
  return { args, created: () => creates };
}
test("successful exact candidate submits once", async () => {
  const f = fixture();
  assert.deepEqual(await submitValidated(f.args), { run });
  assert.equal(f.created(), 1);
});
test("failed lint, browser, cancelled and missing evidence never invoke create", async () => {
  for (const reason of ["lint failed", "Playwright failed", "cancelled", "missing evidence"]) {
    const f = fixture({ validations: [new Error(reason)] });
    await assert.rejects(submitValidated(f.args), { message: reason });
    assert.equal(f.created(), 0);
  }
});
test("new failed or changed attempt cannot submit previous success", async () => {
  for (const newer of [new Error("newer failure"), { id: 11, run_attempt: 1 }, { id: 10, run_attempt: 2 }]) {
    const f = fixture({ validations: [run, newer] });
    await assert.rejects(submitValidated(f.args));
    assert.equal(f.created(), 0);
  }
});
test("head or base change at each submission boundary rejects creation", async () => {
  for (const staleAt of [1, 2, 3]) {
    const f = fixture({ staleAt });
    await assert.rejects(submitValidated(f.args), /changed/);
    assert.equal(f.created(), 0);
  }
});
test("existing exact PR is returned and never duplicated", async () => {
  const existing = { headRefOid: identity.head, url: "https://github.com/darothub/orire/pull/1" };
  const f = fixture({ existing: [existing] });
  assert.deepEqual(await submitValidated(f.args), { existing });
  assert.equal(f.created(), 0);
});
test("ambiguous or mismatched existing PR fails closed", async () => {
  for (const existing of [[{ headRefOid: identity.base }], [{ headRefOid: identity.head }, { headRefOid: identity.head }]]) {
    const f = fixture({ existing });
    await assert.rejects(submitValidated(f.args), /identity/);
    assert.equal(f.created(), 0);
  }
});
