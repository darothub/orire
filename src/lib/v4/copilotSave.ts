import type { SavedOccTurn } from "@/lib/occ/conversationSave";
import type { CopilotResume } from "./copilotResume";

type Snapshot = {
  id?: string;
  expectedUpdatedAt?: string;
  createKey?: string;
  title: string;
  resume: CopilotResume;
  context: { cvDocumentId: string | null; jobDescription: string | null };
};

// Chunk an offline backlog without breaking a message or the JSON byte limit.
// Resume boundaries are absolute sequence numbers, even on a partial save.
export function encodeChatSave(snapshot: Snapshot, turns: SavedOccTurn[], start: number) {
  if (start < 0 || start > turns.length || (!snapshot.id && start !== 0)) throw new Error("Invalid chat position");
  const encoder = new TextEncoder();
  // At most 24 messages of 2,500 characters fit the 60,000-character budget
  // in the worst case. Escaping and non-ASCII text can require smaller batches.
  let count = Math.min(24, turns.length - start);
  for (;;) {
    const end = start + count;
    const body = JSON.stringify({
      ...snapshot,
      primaryAgent: "review", usedAgents: ["review"],
      appendFrom: snapshot.id ? start : undefined,
      turns: turns.slice(start, end),
      resume: { ...snapshot.resume, historyStart: Math.min(snapshot.resume.historyStart, end) },
    });
    if (encoder.encode(body).byteLength <= 80000) return { body, end };
    if (count < 2) throw new Error("Chat context exceeds save limit");
    count = Math.floor(count / 2);
  }
}
