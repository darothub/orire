import { test, expect } from "./fixtures";
import { createApplication, listApplications, deleteApplication, updateApplication } from "../src/modules/applications/infrastructure/persistence";
import { sampleCV } from "../src/lib/cv/sample";

const input = { company: "Synthetic company", role: "Engineer", status: "saved" as const, notes: "", link: null, documentId: null };

test("application creation validates CV ownership and retains history after document deletion", async ({ db, e2eUser }) => {
  const other = await db.user.create({ data: { name: "Another owner" } });
  try {
    const foreign = await db.document.create({ data: { userId: other.id, title: "Private", data: JSON.parse(JSON.stringify(sampleCV)) } });
    expect(await createApplication(e2eUser.id, { ...input, documentId: foreign.id })).toEqual({ ok: false, reason: "document-not-found" });
    const owned = await db.document.create({ data: { userId: e2eUser.id, title: "Owned", data: JSON.parse(JSON.stringify(sampleCV)) } });
    const result = await createApplication(e2eUser.id, { ...input, documentId: owned.id });
    if (!result.ok) throw new Error("Owned application was rejected");
    expect(await updateApplication(other.id, result.application.id, { status: "offer" })).toBe(false);
    expect(await deleteApplication(other.id, result.application.id)).toBe(false);
    await db.document.delete({ where: { id: owned.id } });
    expect(await listApplications(e2eUser.id)).toMatchObject([{ id: result.application.id, status: "saved", documentId: owned.id }]);
  } finally { await db.user.delete({ where: { id: other.id } }); }
});

test("parallel application creation cannot exceed the account cap", async ({ db, e2eUser }) => {
  await db.occApplication.createMany({ data: Array.from({ length: 199 }, () => ({ ...input, userId: e2eUser.id })) });
  const result = await Promise.all([createApplication(e2eUser.id, input), createApplication(e2eUser.id, input)]);
  expect(result.filter(r => r.ok)).toHaveLength(1);
  expect(result.filter(r => !r.ok)).toEqual([{ ok: false, reason: "limit" }]);
  expect(await db.occApplication.count({ where: { userId: e2eUser.id } })).toBe(200);
});
