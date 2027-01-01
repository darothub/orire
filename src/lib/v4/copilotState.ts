import { CHAT_HISTORY_TEXT_MAX, CHAT_STATE_MAX, type ChatTurn } from "@/lib/occ/chat";
import type { SavedOccTurn } from "@/lib/occ/conversationSave";
import type { LastResult } from "./copilotTask";
import type { Proposals } from "./copilotEdits";

const clip = (s: string, max: number) => s.length > max ? `${s.slice(0, max)}…` : s;

/** A past message for the interpreter. Cards never enter the text, so a decision adds a short note of what it was about. */
export function historyTurn({ role, text, record }: SavedOccTurn): ChatTurn {
  if (!record || record.kind === "cv" || record.kind === "compared") return { role, text };
  const wording = record.kind === "approved" || record.kind === "declined";
  const items = record.changes.slice(0, 6).map(c => clip(c.label, 80) + (wording && c.after ? `: "${clip(c.after, 90)}"` : ""));
  const note = clip(` [${record.kind}: ${items.join("; ") || record.title}${record.skipped?.length ? `. Skipped: ${record.skipped.slice(0, 6).map(s => clip(s, 60)).join("; ")}` : ""}]`, 700);
  return { role, text: text.slice(0, CHAT_HISTORY_TEXT_MAX - note.length) + note };
}

/**
 * What is on screen, for the interpreter. Cards never enter the text history, so without this
 * "use the second one" or "why did you change that?" would have nothing to refer to.
 */
export function copilotState({ proposals: shown, open = true, last, screen, offer, awaitingApproval, keywords }: { proposals: Proposals | null; /** False once the CV has changed under them: they can no longer be chosen. */ open?: boolean; last?: LastResult; screen?: string; offer?: { action: string; parts?: string[] }; awaitingApproval?: boolean; keywords?: { coverage: number; found: string[]; missing: string[] } }): string | undefined {
  const proposals = open ? shown : null;
  const items = !proposals ? [] : proposals.kind === "refine"
    ? proposals.changes.map((c, i) => ({ n: i + 1, target: c.label, wording: clip(c.after.join(" / "), 160), ...(proposals.skipped?.has(i + 1) ? { skipped: true } : {}) }))
    : proposals.advice.recommendations.map((r, i) => ({ n: i + 1, target: clip(r.requirement, 100), wording: clip(r.sampleWording ?? "", 160), ...(proposals.skipped?.has(i + 1) ? { skipped: true } : {}) }));
  const state: Record<string, unknown> = {
    ...(keywords ? { keywords: { coverage: keywords.coverage, found: keywords.found.slice(0, 40), missing: keywords.missing.slice(0, 40) } } : {}),
    ...(screen ? { screen } : {}),
    ...(offer ? { offer } : {}),
    ...(awaitingApproval ? { awaitingApproval } : {}),
    ...(items.length ? { suggestions: { from: proposals!.kind, items } } : last ? { lastResult: { action: last.intent, result: clip(last.result, 600) } } : {}),
  };
  if (!Object.keys(state).length) return undefined;
  while (JSON.stringify(state).length > CHAT_STATE_MAX && items.length > 1) items.pop();
  // The keyword result is background. What the user can act on matters more.
  if (JSON.stringify(state).length > CHAT_STATE_MAX) delete state.keywords;
  const text = JSON.stringify(state);
  return text.length <= CHAT_STATE_MAX ? text : undefined;
}
