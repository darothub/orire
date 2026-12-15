import { test, expect } from "./fixtures";
import { sampleCV } from "../src/lib/cv/sample";
import { loadWorking, saveWorking, saveBoundWorking } from "../src/modules/documents/infrastructure/working";
import {
  activateLibraryVersion,
  createLibraryVersion,
  deleteLibraryVersion,
  duplicateLibraryVersion,
  listLibrary,
  updateLibraryMetadata,
} from "../src/modules/documents/infrastructure/library";
import { loadFacts, mergeFactLedger } from "../src/modules/documents/infrastructure/facts";

const content = { data: sampleCV, template: "aurora", baseline: null };

test("parallel first autosaves converge on one owned working CV", async ({ db, e2eUser }) => {
  const ids = await Promise.all([
    saveWorking(e2eUser.id, content),
    saveWorking(e2eUser.id, content),
  ]);
  expect(new Set(ids).size).toBe(1);
  expect(await db.document.count({ where: { userId: e2eUser.id } })).toBe(1);
  expect(await loadWorking(e2eUser.id)).toMatchObject({ id: ids[0], data: sampleCV });
  expect((await db.user.findUniqueOrThrow({ where: { id: e2eUser.id } })).activeDocumentId).toBe(ids[0]);
  await updateLibraryMetadata(e2eUser.id, ids[0], { title: "Manually named CV" });
  await saveWorking(e2eUser.id, content);
  expect(await loadWorking(e2eUser.id)).toMatchObject({ title: "Manually named CV" });
});

test("deleting a version while another request activates it leaves an owned active pointer", async ({ db, e2eUser }) => {
  const fallback = await createLibraryVersion(e2eUser.id, { ...content, title: "Fallback" });
  const target = await createLibraryVersion(e2eUser.id, { ...content, title: "Target", makeActive: false });
  const [deleted] = await Promise.all([
    deleteLibraryVersion(e2eUser.id, target),
    activateLibraryVersion(e2eUser.id, target),
  ]);
  expect(deleted.ok).toBe(true);
  expect(await db.document.findUnique({ where: { id: target } })).toBeNull();
  expect(await listLibrary(e2eUser.id)).toMatchObject({ activeId: fallback, versions: [{ id: fallback }] });
});

test("a legacy foreign pointer never supplies documents for reads or changes", async ({ db, e2eUser }) => {
  const foreignUser = await db.user.create({ data: { name: "Separate CV owner" } });
  try {
    const foreign = await createLibraryVersion(foreignUser.id, { ...content, title: "Private CV" });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: foreign } });
    expect(await loadWorking(e2eUser.id)).toBeNull();
    expect(await listLibrary(e2eUser.id)).toEqual({ activeId: null, versions: [] });
    expect(await activateLibraryVersion(e2eUser.id, foreign)).toBe(false);
    expect(await duplicateLibraryVersion(e2eUser.id, foreign)).toBeNull();
    expect(await updateLibraryMetadata(e2eUser.id, foreign, {})).toBe(false);
    expect(await deleteLibraryVersion(e2eUser.id, foreign)).toEqual({ ok: false, activeId: null });
    const saved = await saveWorking(e2eUser.id, content);
    expect(saved).not.toBe(foreign);
    expect(await loadWorking(foreignUser.id)).toMatchObject({ id: foreign, title: "Private CV" });
  } finally {
    await db.user.delete({ where: { id: foreignUser.id } });
  }
});

test("parallel fact edits preserve both updates and a newer tombstone", async ({ e2eUser }) => {
  const fact = (id: string) => ({
    id, area: "Work history", question: "What did you do?", answer: "Reviewed UI copy",
    job: "Editor", createdAt: 100, updatedAt: 100,
  });
  const old = fact("old");
  const added = fact("added");
  const removed = { ...old, answer: "", deleted: true, updatedAt: 200 };
  await mergeFactLedger(e2eUser.id, [old]);
  await Promise.all([
    mergeFactLedger(e2eUser.id, [added, old]),
    mergeFactLedger(e2eUser.id, [removed]),
  ]);
  expect(await loadFacts(e2eUser.id)).toEqual(expect.arrayContaining([added, removed]));
});

test("bound autosave rejects stale versions, switched targets and deleted targets", async ({ db, e2eUser }) => {
  const first = await saveBoundWorking(e2eUser.id, { ...content, expected: null });
  expect(first.ok).toBe(true);
  if (!first.ok) throw new Error("First save failed");
  const expected = { id: first.id, updatedAt: first.updatedAt };
  const newer = { ...sampleCV, basics: { ...sampleCV.basics, summary: "Newer edit" } };
  const saved = await saveBoundWorking(e2eUser.id, { ...content, data: newer, expected });
  expect(saved.ok).toBe(true);
  expect(await saveBoundWorking(e2eUser.id, { ...content, expected })).toEqual({ ok: false, reason: "conflict" });
  expect(await saveBoundWorking(e2eUser.id, { ...content, expected: null })).toEqual({ ok: false, reason: "conflict" });
  const other = await createLibraryVersion(e2eUser.id, { ...content, title: "Other document" });
  expect(await saveBoundWorking(e2eUser.id, { ...content, expected })).toEqual({ ok: false, reason: "conflict" });
  expect(await loadWorking(e2eUser.id)).toMatchObject({ id: other, title: "Other document", data: sampleCV });
  await deleteLibraryVersion(e2eUser.id, first.id);
  expect(await saveBoundWorking(e2eUser.id, { ...content, expected })).toEqual({ ok: false, reason: "conflict" });
  expect(await db.document.count({ where: { userId: e2eUser.id } })).toBe(1);
});
