import { parseResume, type CopilotResume } from "@/lib/v4/copilotResume";
import { isWorkspaceJobRef, type WorkspaceJobRef } from "@/modules/applications/contracts";
import { parseChatRecord, type ChatRecord } from "./chatRecord";
import { DEFAULT_OCC_AGENT, OCC_AGENTS, type OccAgentId } from "./agents";

/** `at` is when the turn was said. Turns are saved in batches, so the save time is not the same thing. */
export type SavedOccTurn = { role: "you" | "OCC"; text: string; at?: string; record?: ChatRecord };
const isIsoTime = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v) && Number.isFinite(Date.parse(v));
/** The stored time of a turn. A device clock that runs ahead cannot date a message in the future. */
export const turnTime = (turn: SavedOccTurn, now = Date.now()) => new Date(turn.at ? Math.min(Date.parse(turn.at), now) : now);
/** What a chat was about. The CV is a saved library version, never CV text. */
export type OccChatContext = { cvDocumentId: string | null; jobDescription: string | null; workspaceJobRef?: WorkspaceJobRef };
export const CHAT_JD_MAX = 15000;
export const isConversationCreateKey = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value);

export type SaveOccConversation = {
  id?: string;
  expectedUpdatedAt?: string;
  /** Existing message count. Present only for versioned, append-only updates. */
  appendFrom?: number;
  createKey?: string;
  /** Optional idempotency key for versioned appends, including context-only writes. */
  appendKey?: string;
  /** Present only when the client sent it; absent leaves the stored context alone. */
  context?: OccChatContext;
  resume?: CopilotResume;
  title: string;
  primaryAgent: OccAgentId;
  usedAgents: OccAgentId[];
  turns: SavedOccTurn[];
};

/** One saved message. It must hold the longest request the composer accepts. */
export const SAVED_TURN_MAX = 4000;
export const SAVED_BATCH_MAX = 60000;

const turnRecordLength = (record?: ChatRecord) => record ? JSON.stringify(record).length : 0;
export const turnLength = (turn: SavedOccTurn) => turn.text.length + turnRecordLength(turn.record);

/** Explicit transcript-only saving; document contents are intentionally excluded. */
export function validateOccConversationSave(input: unknown): SaveOccConversation | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const x = input as Record<string, unknown>;
  const ids = new Set<string>(OCC_AGENTS.map(agent => agent.id));
  if (x.id !== undefined && (typeof x.id !== "string" || x.id.length > 100 || !/^c[a-z0-9]+$/i.test(x.id))) return null;
  if (x.expectedUpdatedAt !== undefined && (!isIsoTime(x.expectedUpdatedAt))) return null;
  if (!x.id && x.expectedUpdatedAt !== undefined) return null;
  if (x.createKey !== undefined && (x.id !== undefined || !isConversationCreateKey(x.createKey))) return null;
  const offset = x.appendFrom;
  if (offset !== undefined && (!x.id || !x.expectedUpdatedAt || typeof offset !== "number" ||
      !Number.isSafeInteger(offset) || offset < 0 || offset > 2147483547)) return null;
  if (x.appendKey !== undefined && (offset === undefined || !isConversationCreateKey(x.appendKey))) return null;
  if (typeof x.title !== "string" || x.title.trim().length < 1 || x.title.length > 120 ||
      typeof x.primaryAgent !== "string" || !ids.has(x.primaryAgent) ||
      !Array.isArray(x.usedAgents) || x.usedAgents.length > 4 ||
      x.usedAgents.some(v => typeof v !== "string" || !ids.has(v)) ||
      !Array.isArray(x.turns) || (!x.turns.length && !offset) || x.turns.length > 100) return null;
  let context: OccChatContext | undefined;
  if (x.context !== undefined) {
    if (!x.context || typeof x.context !== "object" || Array.isArray(x.context)) return null;
    const c = x.context as Record<string, unknown>;
    const doc = c.cvDocumentId ?? null;
    const jd = c.jobDescription ?? null;
    if (doc !== null && (typeof doc !== "string" || doc.length > 100 || !/^c[a-z0-9]+$/i.test(doc))) return null;
    if (jd !== null && (typeof jd !== "string" || jd.length > CHAT_JD_MAX)) return null;
    const jobRef = c.workspaceJobRef;
    if (jobRef !== undefined && (!isWorkspaceJobRef(jobRef) || typeof jd !== "string" || jd.trim().length < 30)) return null;
    context = { cvDocumentId: doc as string | null, jobDescription: typeof jd === "string" && jd.trim() ? jd.trim() : null,
      ...(isWorkspaceJobRef(jobRef) ? { workspaceJobRef: { id: jobRef.id, updatedAt: jobRef.updatedAt } } : {}) };
  }
  const resume = parseResume(x.resume, (offset ?? 0) + x.turns.length);
  if (x.resume !== undefined && (!resume || !context ||
      (resume.draftMissing && context.cvDocumentId) ||
      (resume.temporaryJob && context.jobDescription))) return null;
  const turns: SavedOccTurn[] = [];
  let total = 0;
  for (const turn of x.turns) {
    if (!turn || typeof turn !== "object" || Array.isArray(turn)) return null;
    const t = turn as Record<string, unknown>;
    if ((t.role !== "you" && t.role !== "OCC") || typeof t.text !== "string" ||
      t.text.trim().length < 1 || t.text.length > SAVED_TURN_MAX || t.at !== undefined && !isIsoTime(t.at)) return null;
    const record = t.record === undefined ? undefined : parseChatRecord(t.record);
    if (record === null || record && t.role !== "OCC") return null;
    total += t.text.length + turnRecordLength(record);
    turns.push({ role: t.role, text: t.text, ...(isIsoTime(t.at) ? { at: t.at } : {}), ...(record ? { record } : {}) });
  }
  if (total > SAVED_BATCH_MAX) return null;
  return { ...(x.id ? { id: x.id as string } : {}),
    ...(offset !== undefined ? { appendFrom: offset } : {}),
    ...(x.expectedUpdatedAt ? { expectedUpdatedAt: x.expectedUpdatedAt as string } : {}),
    ...(typeof x.appendKey === "string" ? { appendKey: x.appendKey } : {}),
    ...(typeof x.createKey === "string" ? { createKey: x.createKey } : {}),
    ...(context ? { context } : {}),
    ...(resume ? { resume } : {}),
    title: x.title.trim(),
    primaryAgent: (x.primaryAgent as OccAgentId) || DEFAULT_OCC_AGENT,
    usedAgents: [...new Set(x.usedAgents as OccAgentId[])],
    turns,
  };
}
