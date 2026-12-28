import { expect, it } from "vitest";
import { sampleCV } from "@/lib/cv/sample";
import { validateOccConversationSave } from "./conversationSave";
import { encodeChatSave } from "@/lib/v4/copilotSave";
import { recordChanges } from "@/lib/v4/chatRecordChanges";
import { chatRecord, parseChatRecord, RECORD_MAX_BYTES } from "./chatRecord";

const size = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).byteLength;
const change = { label: "Summary", before: "Old", after: "New" };
const record = chatRecord({ kind: "approved", title: "You approved 1 change", changes: [change], skipped: ["Headline"], cv: { id: "cdoc1", savedAt: "2026-12-28T10:00:00.000Z" } });

it("describes only what changed, never the whole CV", () => {
  const after = structuredClone(sampleCV);
  after.basics.summary = "A new summary.";
  expect(recordChanges(sampleCV, after)).toEqual([{ label: "Summary", before: sampleCV.basics.summary, after: "A new summary." }]);
  after.basics.location = "Lisbon";
  expect(recordChanges(sampleCV, after).map(c => c.label)).toEqual(["Contact", "Summary"]);
});
it("keeps the record small and counts what it left out", () => {
  const big = chatRecord({ kind: "suggested", title: "Suggested edits", changes: Array.from({ length: 30 }, () => ({ label: "Role", before: "語".repeat(900), after: "語".repeat(5000) })) });
  expect(size(big)).toBeLessThanOrEqual(RECORD_MAX_BYTES);
  expect(big.changes.length + big.more!).toBe(30);
  expect(parseChatRecord(JSON.parse(JSON.stringify(big)))).toEqual(big);
});
it("refuses unknown fields, whole documents and bad references", () => {
  expect(parseChatRecord(JSON.parse(JSON.stringify(record)))).toEqual(record);
  for (const bad of [{ ...record, v: 2 }, { ...record, cvData: sampleCV }, { ...record, kind: "apply" }, { ...record, title: " " }, { ...record, changes: [{ ...change, id: "x" }] },
    { ...record, changes: [{ ...change, after: "x".repeat(3001) }] }, { ...record, cv: { id: "../x" } }, { ...record, cv: { id: "cdoc1", savedAt: "now" } }, null, []]) expect(parseChatRecord(bad)).toBeNull();
});
it("saves a record only on Copilot's messages, and splits a long backlog into valid requests", () => {
  const base = { title: "Chat", resume: { composerMode: "auto" as const, historyStart: 0, temporaryJob: false, draftMissing: false }, context: { cvDocumentId: null, jobDescription: null } };
  const large = chatRecord({ kind: "suggested", title: "Suggested edits", changes: Array.from({ length: 3 }, () => ({ label: "Role", before: "x".repeat(1800), after: "y".repeat(1800) })) });
  const turns = Array.from({ length: 24 }, () => ({ role: "OCC" as const, text: "z".repeat(3000), record: large }));
  let start = 0;
  while (start < turns.length) {
    const { body, end } = encodeChatSave(start ? { ...base, id: "c123", expectedUpdatedAt: "2026-12-19T13:00:00.000Z" } : base, turns, start);
    const parsed = validateOccConversationSave(JSON.parse(body));
    expect(parsed?.turns[0].record).toEqual(large);
    expect(end).toBeGreaterThan(start);
    start = end;
  }
  const { body } = encodeChatSave(base, [{ role: "you", text: "Hi", record }], 0);
  expect(validateOccConversationSave(JSON.parse(body))).toBeNull();
});
