import { COPILOT_AGENTS, type CopilotAgent } from "./copilot";

// A checkpoint contains no document text, pending prompts or executable actions.
export type CopilotResume = {
  composerMode: CopilotAgent;
  historyStart: number;
  draftMissing: boolean;
  temporaryJob: boolean;
};

export function parseResume(raw: unknown, turns: number): CopilotResume | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const { composerMode, historyStart, draftMissing, temporaryJob } = raw as Record<string, unknown>;
  const mode = COPILOT_AGENTS.find(a => a.id === composerMode);
  if (!mode || typeof historyStart !== "number" || !Number.isInteger(historyStart) ||
      historyStart < 0 || historyStart > turns || typeof draftMissing !== "boolean" ||
      typeof temporaryJob !== "boolean") return null;
  return { composerMode: mode.id, historyStart, draftMissing, temporaryJob };
}

export function restoreResume(raw: unknown, turns: number, lostVersion: boolean): CopilotResume {
  const saved = parseResume(raw, turns);
  if (!saved) return { composerMode: "auto", historyStart: turns, draftMissing: false, temporaryJob: false };
  // Messages remain visible, but a missing document cannot ground a new answer.
  if (lostVersion || saved.draftMissing || saved.temporaryJob) return { ...saved, historyStart: turns };
  return saved;
}
