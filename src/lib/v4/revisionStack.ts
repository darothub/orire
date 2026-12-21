import type { RestoreDirection } from "./cvResource";

type Event = { id: string; operation: string; targetRevisionId: string | null };
type Result = { ok: true; id: string } | { ok: false; reason: "conflict" | "no-history" };

/** The audit log is never rewritten. Replay only metadata in saved order. */
export function revisionTarget(events: Event[], direction: RestoreDirection): Result {
  const undo: string[] = [], redo: string[] = [];
  for (const event of events) {
    if (event.operation === "edit" && event.targetRevisionId === null) {
      undo.push(event.id);
      redo.length = 0;
      continue;
    }
    const from = event.operation === "undo" ? undo : event.operation === "redo" ? redo : null;
    const to = event.operation === "undo" ? redo : undo;
    if (!from || !event.targetRevisionId || from.at(-1) !== event.targetRevisionId) return { ok: false, reason: "conflict" };
    from.pop();
    to.push(event.targetRevisionId);
  }
  const id = (direction === "undo" ? undo : redo).at(-1);
  return id ? { ok: true, id } : { ok: false, reason: "no-history" };
}
