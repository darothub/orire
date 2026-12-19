import { expect, it } from "vitest";
import { validateOccConversationSave, type SavedOccTurn } from "@/lib/occ/conversationSave";
import { encodeChatSave } from "./copilotSave";

const snapshot = {
  title: "Conversation", context: { cvDocumentId: null, jobDescription: "界".repeat(15000) },
  resume: { composerMode: "auto" as const, historyStart: 99, temporaryJob: false, draftMissing: false },
};
const existing = { id: "c123", expectedUpdatedAt: "2026-12-19T13:00:00.000Z" };

it("saves a backlog in bounded UTF-8 requests and keeps message order", () => {
  const turns: SavedOccTurn[] = Array.from({ length: 108 }, (_, i) => ({
    role: i % 2 ? "you" : "OCC", text: String(i) + "語".repeat(2400),
  }));
  const recovered: SavedOccTurn[] = [];
  let start = 0;
  while (start < turns.length) {
    const { end, body } = encodeChatSave(start ? { ...snapshot, ...existing } : snapshot, turns, start);
    expect(end > start).toBe(true);
    expect(new TextEncoder().encode(body).byteLength <= 80000).toBe(true);
    const parsed = validateOccConversationSave(JSON.parse(body));
    expect(parsed?.appendFrom).toBe(start || undefined);
    expect(parsed?.resume?.historyStart).toBe(Math.min(99, end));
    recovered.push(...parsed!.turns);
    start = end;
  }
  expect(recovered).toEqual(turns);
});

it("updates attachment settings without sending old transcript text", () => {
  const { body, end } = encodeChatSave({ ...existing, ...snapshot }, [{ role: "you", text: "private" }], 1);
  expect(end).toBe(1);
  expect(body.includes("private")).toBe(false);
  expect(validateOccConversationSave(JSON.parse(body))?.turns).toEqual([]);
});
