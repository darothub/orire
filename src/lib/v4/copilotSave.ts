import { SAVED_BATCH_MAX, SAVED_TURN_MAX, turnLength, type SavedOccTurn, type OccChatContext } from "@/lib/occ/conversationSave";
import type { CopilotResume } from "./copilotResume";

type Snapshot = {
  id?: string;
  expectedUpdatedAt?: string;
  createKey?: string;
  appendKey?: string;
  title: string;
  resume: CopilotResume;
  context: OccChatContext;
};

// Chunk an offline backlog without breaking a message or the JSON byte limit.
// Resume boundaries are absolute sequence numbers, even on a partial save.
export function encodeChatSave(snapshot: Snapshot, turns: SavedOccTurn[], start: number, baseSequence = 0) {
  const offset = start - baseSequence;
  if (baseSequence < 0 || offset < 0 || offset > turns.length || (!snapshot.id && (start !== 0 || baseSequence !== 0))) throw new Error("Invalid chat position");
  const encoder = new TextEncoder();
  // Only as many messages as fit the character budget when every one is full
  // length. Escaping and non-ASCII text can require smaller batches.
  let count = Math.min(Math.floor(SAVED_BATCH_MAX / SAVED_TURN_MAX), turns.length - offset);
  for (;;) {
    const end = start + count;
    const body = JSON.stringify({
      ...snapshot,
      primaryAgent: "review", usedAgents: ["review"],
      appendFrom: snapshot.id ? start : undefined,
      turns: turns.slice(offset, offset + count),
      resume: { ...snapshot.resume, historyStart: Math.min(snapshot.resume.historyStart, end) },
    });
    const length = turns.slice(offset, offset + count).reduce((n, t) => n + turnLength(t), 0);
    if (length <= SAVED_BATCH_MAX && encoder.encode(body).byteLength <= 80000) return { body, end };
    if (count < 2) throw new Error("Chat context exceeds save limit");
    count = Math.floor(count / 2);
  }
}

// Two bounded background retries, then wait for reconnection or manual retry.
export function chatRetryDelay(failures: number) {
  return failures === 1 ? 4000 : failures === 2 ? 8000 : null;
}
