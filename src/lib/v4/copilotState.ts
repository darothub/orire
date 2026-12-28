import { CHAT_STATE_MAX } from "@/lib/occ/chat";
import type { LastResult } from "./copilotTask";
import type { Proposals } from "./copilotEdits";

const clip = (s: string, max: number) => s.length > max ? `${s.slice(0, max)}…` : s;

/**
 * What is on screen, for the interpreter. Cards never enter the text history, so without this
 * "use the second one" or "why did you change that?" would have nothing to refer to.
 */
export function copilotState({ proposals: shown, open = true, last, screen, offer, awaitingApproval }: { proposals: Proposals | null; /** False once the CV has changed under them: they can no longer be chosen. */ open?: boolean; last?: LastResult; screen?: string; offer?: { action: string; parts?: string[] }; awaitingApproval?: boolean }): string | undefined {
  const proposals = open ? shown : null;
  const items = !proposals ? [] : proposals.kind === "refine"
    ? proposals.changes.map((c, i) => ({ n: i + 1, target: c.label, wording: clip(c.after.join(" / "), 160), ...(proposals.skipped?.has(i + 1) ? { skipped: true } : {}) }))
    : proposals.advice.recommendations.map((r, i) => ({ n: i + 1, target: clip(r.requirement, 100), wording: clip(r.sampleWording ?? "", 160), ...(proposals.skipped?.has(i + 1) ? { skipped: true } : {}) }));
  const state: Record<string, unknown> = {
    ...(screen ? { screen } : {}),
    ...(offer ? { offer } : {}),
    ...(awaitingApproval ? { awaitingApproval } : {}),
    ...(items.length ? { suggestions: { from: proposals!.kind, items } } : last ? { lastResult: { action: last.intent, result: clip(last.result, 600) } } : {}),
  };
  if (!Object.keys(state).length) return undefined;
  while (JSON.stringify(state).length > CHAT_STATE_MAX && items.length > 1) items.pop();
  const text = JSON.stringify(state);
  return text.length <= CHAT_STATE_MAX ? text : undefined;
}
