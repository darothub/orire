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

test("shared history records Studio and Copilot changes, not rejected or unchanged saves", async ({ db, e2eUser }) => {
  const { updateCvResource } = await import("../src/modules/documents/infrastructure/sharedCv");
  const { listDocumentRevisions, readDocumentRevision } = await import("../src/modules/documents/infrastructure/documentHistory");
  const userId = e2eUser.id;
  const id = await saveWorking(userId, content);
  const initial = (await loadWorking(userId))!;
  expect(await listDocumentRevisions(userId, id)).toEqual({ revisions: [], nextCursor: null });
  const manual = { ...sampleCV, basics: { ...sampleCV.basics, summary: "Manual summary" } };
  const saved = await saveBoundWorking(userId, { ...content, data: manual, expected: initial });
  if (!saved.ok) throw new Error("Manual save failed");
  const noop = await saveBoundWorking(userId, { ...content, data: manual, expected: saved });
  if (!noop.ok) throw new Error("No-op save failed");
  const conversation = await db.occConversation.create({ data: { userId } });
  const change = { data: manual, template: "noir" };
  const updated = await updateCvResource(userId, noop, change, conversation.id);
  if (!updated.ok) throw new Error("Copilot save failed");
  expect(await updateCvResource(userId, noop, change)).toEqual({ ok: false, reason: "conflict" });
  const { revisions } = await listDocumentRevisions(userId, id);
  expect(revisions).toMatchObject([
    { source: "copilot", changedSections: ["template"], conversationId: conversation.id },
    { source: "studio", changedSections: ["basics"], conversationId: null },
  ]);
  expect(await readDocumentRevision(userId, id, revisions[1].id)).toMatchObject({
    before: { data: sampleCV, template: "aurora" }, after: { data: manual, template: "aurora" },
  });
  expect(await readDocumentRevision(userId, id, revisions[0].id)).toMatchObject({
    before: { data: manual, template: "aurora" }, after: change,
  });
  expect((await listDocumentRevisions(userId, id, revisions[0].toUpdatedAt)).revisions).toEqual([revisions[1]]);
  const stranger = await db.user.create({ data: { name: "Other owner" } });
  try {
    expect(await listDocumentRevisions(stranger.id, id)).toEqual({ revisions: [], nextCursor: null });
    expect(await readDocumentRevision(stranger.id, id, revisions[0].id)).toBeNull();
    const foreignChat = await db.occConversation.create({ data: { userId: stranger.id } });
    const result = await updateCvResource(userId, updated.resource, { ...change, template: "aurora" }, foreignChat.id);
    expect(result.ok).toBe(true);
    expect((await listDocumentRevisions(userId, id)).revisions[0].conversationId).toBeNull();
  } finally { await db.user.delete({ where: { id: stranger.id } }); }
  await db.occConversation.delete({ where: { id: conversation.id } });
  expect(await readDocumentRevision(userId, id, revisions[0].id)).toMatchObject({ conversationId: null });
  await deleteLibraryVersion(userId, id);
  expect(await db.documentRevision.count({ where: { documentId: id } })).toBe(0);
});

test("approved linked edit atomically preserves manual work and rejects competing stale edits", async ({ db, e2eUser }) => {
  const { commitCopilotStudioEdit } = await import("../src/modules/documents/infrastructure/sharedCv");
  const userId = e2eUser.id;
  const id = await saveWorking(userId, content);
  const initial = (await loadWorking(userId))!;
  const before = { data: { ...sampleCV, basics: { ...sampleCV.basics, summary: "Manual work before approval" } }, template: "aurora" };
  const after = { ...before, data: { ...before.data, experience: [] } };
  const conversation = await db.occConversation.create({ data: { userId } });
  const input = { expected: initial, before, after, baseline: null, conversationId: conversation.id };
  const results = await Promise.all([commitCopilotStudioEdit(userId, input), commitCopilotStudioEdit(userId, input)]);
  expect(results.filter(result => result.ok)).toHaveLength(1);
  expect(results.filter(result => !result.ok)).toEqual([{ ok: false, reason: "conflict" }]);
  const rows = await db.documentRevision.findMany({ where: { documentId: id }, orderBy: { toUpdatedAt: "asc" } });
  expect(rows).toMatchObject([
    { source: "studio", before: { data: sampleCV, template: "aurora" }, after: before },
    { source: "copilot", before, after, conversationId: conversation.id, changedSections: ["experience"] },
  ]);
  expect(rows[0].toUpdatedAt).toEqual(rows[1].fromUpdatedAt);
  expect(await loadWorking(userId)).toMatchObject({ id, data: after.data, baseline: before.data });
  expect((await db.user.findUniqueOrThrow({ where: { id: userId } })).activeDocumentId).toBe(id);
});

test("saved restoration is exact, audited, owner-bound, conflict-safe and survives a divergent edit", async ({ db, e2eUser }) => {
  const { updateCvResource, previewCvRestore, restoreCvResource } = await import("../src/modules/documents/infrastructure/sharedCv");
  const userId = e2eUser.id;
  const id = await saveWorking(userId, content);
  const initial = (await loadWorking(userId))!;
  const manual = { ...sampleCV, basics: { ...sampleCV.basics, summary: "Manual summary" } };
  const first = await saveBoundWorking(userId, { ...content, data: manual, expected: initial });
  if (!first.ok) throw new Error("Initial edit failed");
  const reduced = { ...manual, experience: manual.experience.map((e, i) => i ? e : { ...e, highlights: e.highlights.slice(0, 2) }) };
  const second = await updateCvResource(userId, first, { data: reduced, template: "noir" });
  if (!second.ok) throw new Error("Second edit failed");
  const events = await db.documentRevision.findMany({ where: { documentId: id }, orderBy: { toUpdatedAt: "asc" } });
  const plan = await previewCvRestore(userId, second.resource, "undo", true);
  if (!plan.ok) throw new Error("No saved undo preview");
  expect(plan.preview).toMatchObject({ targetRevisionId: events[1].id, before: { data: reduced, template: "noir" }, after: { data: manual, template: "aurora" } });
  expect(await db.documentRevision.count({ where: { documentId: id } })).toBe(2);
  const input = { expected: second.resource, direction: "undo" as const, targetRevisionId: events[1].id, linked: true };
  expect(await restoreCvResource(userId, { ...input, targetRevisionId: events[0].id })).toEqual({ ok: false, reason: "conflict" });
  const stranger = await db.user.create({ data: { name: "Other owner" } });
  try {
    expect(await previewCvRestore(stranger.id, second.resource, "undo", false)).toEqual({ ok: false, reason: "not-found" });
    expect(await restoreCvResource(stranger.id, { ...input, linked: false })).toEqual({ ok: false, reason: "not-found" });
  } finally { await db.user.delete({ where: { id: stranger.id } }); }
  const simultaneous = await Promise.all([restoreCvResource(userId, input), restoreCvResource(userId, input)]);
  const undone = simultaneous.find(result => result.ok);
  if (!undone?.ok) throw new Error("Undo failed");
  expect(simultaneous.filter(result => result.ok)).toHaveLength(1);
  expect(undone.resource).toMatchObject({ data: manual, template: "aurora", id });
  expect(await restoreCvResource(userId, input)).toEqual({ ok: false, reason: "conflict" });
  const apply = async (direction: "undo" | "redo", expected: { id: string; updatedAt: string }, targetRevisionId: string) => {
    const p = await previewCvRestore(userId, expected, direction, true);
    expect(p).toMatchObject({ ok: true, preview: { targetRevisionId } });
    const result = await restoreCvResource(userId, { expected, direction, targetRevisionId, linked: true });
    if (!result.ok) throw new Error("Restoration failed");
    return result.resource;
  };
  const original = await apply("undo", undone.resource, events[0].id);
  expect(original.data).toEqual(sampleCV);
  expect(await previewCvRestore(userId, original, "undo", true)).toEqual({ ok: false, reason: "no-history" });
  const redone = await apply("redo", original, events[0].id);
  expect(redone.data).toEqual(manual);
  const latest = await apply("redo", redone, events[1].id);
  expect(latest).toMatchObject({ data: reduced, template: "noir" });
  expect(await previewCvRestore(userId, latest, "redo", true)).toEqual({ ok: false, reason: "no-history" });
  const audit = await db.documentRevision.findMany({ where: { documentId: id }, orderBy: { toUpdatedAt: "asc" } });
  expect(audit.map(r => [r.operation, r.targetRevisionId])).toEqual([
    ["edit", null], ["edit", null], ["undo", events[1].id], ["undo", events[0].id], ["redo", events[0].id], ["redo", events[1].id],
  ]);
  const branch = await apply("undo", latest, events[1].id);
  const divergent = await updateCvResource(userId, branch, { data: { ...manual, basics: { ...manual.basics, summary: "New branch" } }, template: "aurora" });
  if (!divergent.ok) throw new Error("New edit failed");
  expect(await previewCvRestore(userId, divergent.resource, "redo", true)).toEqual({ ok: false, reason: "no-history" });
  const other = await createLibraryVersion(userId, { ...content, title: "Other document" });
  expect(await previewCvRestore(userId, divergent.resource, "undo", true)).toEqual({ ok: false, reason: "conflict" });
  expect(await previewCvRestore(userId, divergent.resource, "undo", false)).toMatchObject({ ok: true });
  expect(await loadWorking(userId)).toMatchObject({ id: other, data: sampleCV });
  expect((await db.document.findUniqueOrThrow({ where: { id } })).baseline).toEqual(initial.baseline);
});

test("selective older restoration preserves later edits, rejects stale or foreign selections and is undoable", async ({ db, e2eUser }) => {
  const { updateCvResource, restoreCvSelection, previewCvRestore, restoreCvResource } = await import("../src/modules/documents/infrastructure/sharedCv");
  const { revisionChanges } = await import("../src/lib/v4/revisionSelection");
  const userId = e2eUser.id;
  const id = await saveWorking(userId, content);
  const initial = (await loadWorking(userId))!;
  const reduced = { ...sampleCV, basics: { ...sampleCV.basics, summary: "First summary" },
    experience: sampleCV.experience.map((e, i) => i ? e : { ...e, highlights: e.highlights.slice(0, 1) }) };
  const first = await updateCvResource(userId, initial, { data: reduced, template: "aurora" });
  if (!first.ok) throw new Error("Initial edit failed");
  const revision = await db.documentRevision.findFirstOrThrow({ where: { documentId: id } });
  const later = { ...reduced, basics: { ...reduced.basics, summary: "Later summary" },
    skills: reduced.skills.map((s, i) => i ? s : { ...s, items: [...s.items, "Later skill"] }) };
  const second = await saveBoundWorking(userId, { ...content, data: later, expected: first.resource });
  if (!second.ok) throw new Error("Later edit failed");
  const options = revisionChanges({ data: sampleCV, template: "aurora" }, { data: reduced, template: "aurora" }, { data: later, template: "aurora" });
  const firstRemoved = options.find(c => c.restored === sampleCV.experience[0].highlights[1])!;
  const lastRemoved = options.find(c => c.restored === sampleCV.experience[0].highlights[2])!;
  const summary = options.find(c => c.label === "Summary")!;
  expect(summary.available).toBe(false);
  const input = { expected: second, targetRevisionId: revision.id, selection: [lastRemoved.id], source: "studio" as const, linked: true };
  for (const selection of [[summary.id], [lastRemoved.id, summary.id], [10000], [lastRemoved.id, lastRemoved.id], []]) {
    expect(await restoreCvSelection(userId, { ...input, selection })).toEqual({ ok: false, reason: "conflict" });
  }
  expect(await restoreCvSelection(userId, { ...input, expected: first.resource })).toEqual({ ok: false, reason: "conflict" });
  expect(await restoreCvSelection(userId, { ...input, targetRevisionId: "foreign-revision" })).toEqual({ ok: false, reason: "conflict" });
  expect(await db.documentRevision.count({ where: { documentId: id } })).toBe(2);
  const stranger = await db.user.create({ data: { name: "Other owner" } });
  try {
    expect(await restoreCvSelection(stranger.id, input)).toEqual({ ok: false, reason: "not-found" });
  } finally { await db.user.delete({ where: { id: stranger.id } }); }
  const simultaneous = await Promise.all([restoreCvSelection(userId, input), restoreCvSelection(userId, input)]);
  const restored = simultaneous.find(result => result.ok);
  if (!restored?.ok) throw new Error("Selective restore failed");
  expect(simultaneous.filter(result => result.ok)).toHaveLength(1);
  expect(restored.resource.data).toMatchObject({ basics: later.basics, skills: later.skills });
  expect(restored.resource.data.experience[0].highlights).toEqual([sampleCV.experience[0].highlights[0], sampleCV.experience[0].highlights[2]]);
  const audit = await db.documentRevision.findFirstOrThrow({ where: { documentId: id, operation: "restore" } });
  expect(audit).toMatchObject({ source: "studio", targetRevisionId: revision.id, changedSections: ["experience"] });
  expect(await previewCvRestore(userId, restored.resource, "undo", true)).toMatchObject({ ok: true, preview: { targetRevisionId: audit.id } });
  const undone = await restoreCvResource(userId, { expected: restored.resource, targetRevisionId: audit.id, direction: "undo", linked: true });
  if (!undone.ok) throw new Error("Undo selection failed");
  expect(undone.resource.data).toEqual(later);
  const result = await restoreCvSelection(userId, { ...input, expected: undone.resource, selection: [firstRemoved.id, lastRemoved.id], source: "copilot" });
  if (!result.ok) throw new Error("Copilot restoration failed");
  expect(result.resource.data.experience).toEqual(sampleCV.experience);
  expect(result.resource.data.basics.summary).toBe("Later summary");
  expect(result.resource.data.skills).toEqual(later.skills);
  expect(await previewCvRestore(userId, result.resource, "redo", true)).toEqual({ ok: false, reason: "no-history" });
  const other = await createLibraryVersion(userId, { ...content, title: "Other CV" });
  expect(await restoreCvSelection(userId, { ...input, expected: result.resource })).toEqual({ ok: false, reason: "conflict" });
  expect(await loadWorking(userId)).toMatchObject({ id: other, data: sampleCV });
});
