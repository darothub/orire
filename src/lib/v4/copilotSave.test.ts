import { expect, it } from "vitest";
import { validateOccConversationSave, type SavedOccTurn } from "@/lib/occ/conversationSave";
import { chatRetryDelay, encodeChatSave } from "./copilotSave";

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

it("appends only new messages when older history was not fetched", () => {
  const turns: SavedOccTurn[] = Array.from({ length: 42 }, (_, i) => ({ role: "you", text: "Turn " + (i + 60) }));
  const { body, end } = encodeChatSave({ ...snapshot, ...existing }, turns, 100, 60);
  expect(end).toBe(102);
  expect(validateOccConversationSave(JSON.parse(body))).toMatchObject({
    appendFrom: 100, turns: turns.slice(40), resume: { historyStart: 99 },
  });
  expect(() => encodeChatSave({ ...snapshot, ...existing }, turns, 59, 60)).toThrow("Invalid chat position");
});

it("retains opaque append keys and stops automatic retries after two attempts", () => {
  const appendKey = "b41bcb82-bd82-43d4-87c2-603a6c4f2d31";
  const { body } = encodeChatSave({ ...snapshot, ...existing, appendKey }, [{ role: "you", text: "Next" }], 1);
  expect(validateOccConversationSave(JSON.parse(body))?.appendKey).toBe(appendKey);
  expect([1, 2, 3, 4].map(chatRetryDelay)).toEqual([4000, 8000, null, null]);
});
