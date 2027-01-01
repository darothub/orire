import type { CVData } from "@/lib/cv/schema";
import { userSupplied, type IntentResult } from "@/lib/occ/chat";
import { evidencePlan, mentions } from "./evidenceScopedEdit";
import type { MultiEditPlan, MultiStep } from "./guidedCvEdit";
import { swapWording } from "./scopedRefine";
import { independentCvEdits, isAtomicCvEdit, type AtomicCvEdit } from "./structuredCvEdit";

export type EditRequest = Extract<IntentResult, { kind: "edit" }>;
export type IntentTask = {
  turns: string[];
  question?: string;
  request?: EditRequest;
  proposal?: CVData;
  proposed?: string[];
  paused?: boolean;
};

const key = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
function rows(cv: CVData) {
  return [
    ...cv.experience.map(e => ({ section: "experience" as const, name: e.company, role: e.role, id: e.id, items: e.highlights })),
    ...cv.projects.map(e => ({ section: "projects" as const, name: e.name, role: e.role, id: e.id, items: e.highlights })),
    ...cv.skills.map(e => ({ section: "skills" as const, name: e.category, role: "", id: e.id, items: e.items })),
  ];
}

/**
 * The task a result belongs to. A model can label the answer to its own question
 * "start"; it still belongs to the open task when it relies on an employer, project
 * or skill group that only the earlier turns named.
 */
export function continuedTask(cv: CVData | null, task: IntentTask | null, result: IntentResult, message: string): IntentTask | null {
  if (!task || result.transition !== "start") return task;
  if (!cv || !task.question || task.proposal) return null;
  const used = result.kind === "edit" ? result.operations.map(op => op.name ?? "").join("\n")
    : result.kind === "clarify" ? result.text : "";
  const earlier = task.turns.join("\n");
  return rows(cv).some(({ name }) => !!name && mentions(name, used) && mentions(name, earlier) && !mentions(name, message))
    ? task : null;
}

/** The CV's wording for the interpreter, without contact fields or internal IDs. Advice about a CV needs
 * to read it, so every entry is included while it fits. What the conversation names comes first:
 * "Replace it" must still show the bullet under discussion. */
export function intentIndex(cv: CVData | null, message: string, turns: readonly string[] = []) {
  if (!cv) return "";
  const text = key([...turns, message].join("\n"));
  const lines = rows(cv).map(row => {
    const named = !!row.name && text.includes(key(row.name));
    const items = row.items.map((item, i) => `${i + 1}: ${item}`);
    return { section: row.section, name: row.name, relevant: named || row.items.some(item => item.length >= 10 && text.includes(key(item))), line: `${row.section}: ${row.name} (${row.role ?? ""}), ${row.items.length} items\n${items.join("\n")}` };
  });
  const basics = [cv.basics.title, cv.basics.summary].filter(Boolean).join("\n");
  // Skills are short and decide what may be recommended, so they come before the longer entries.
  const rest = lines.filter(r => !r.relevant);
  const ordered = [...rest.filter(r => r.section === "skills"), ...rest.filter(r => r.section !== "skills")];
  const parts = [...lines.filter(r => r.relevant).map(r => r.line), basics, ...ordered.map(r => r.line)];
  // Whole entries only: a bullet cut in half would read as evidence.
  let used = 0;
  if (parts[0]) parts[0] = parts[0].slice(0, 5999);
  if (parts.reduce((n, part) => n + part.length + 1, 0) <= 6000) return parts.filter(Boolean).join("\n");
  // Say what was left out, so it isn't taken for missing.
  const shown = parts.filter(part => part && (used + part.length + 1 <= 5700 || !used) && (used += part.length + 1));
  const left = ordered.filter(r => !shown.includes(r.line)).map(r => `${r.section} ${r.name}`);
  const note = left.length ? `\nnot shown here, but in the CV: ${left.join("; ")}`.slice(0, 290) : "";
  return shown.join("\n").slice(0, 6000 - note.length) + note;
}

export function taskContext(task: IntentTask | null) {
  if (!task) return undefined;
  const { turns, question, request, proposed, paused } = task;
  const context = JSON.stringify({ turns, question, request, proposed, paused });
  return context.length <= 6000 ? context : JSON.stringify({ goal: task.turns[0], question: task.question, incomplete: true });
}

/** `choose` lists the roles when only the role is missing, so the user can tap one. */
export type RoleChoice = { op: number; roles: string[] };
type Resolution = { plan: MultiEditPlan } | { error: string; choose?: RoleChoice };

/** The one entry the user was last talking about, when a new message names none. */
function talkedAbout(all: ReturnType<typeof rows>, earlier: readonly string[]): string | null {
  for (const message of [...earlier].reverse()) {
    const names = new Set(all.filter(r => r.name && mentions(r.name, message)).map(r => key(r.name)));
    if (names.size) return names.size === 1 ? [...names][0] : null;
  }
  return null;
}
const unclear = { error: "I couldn't verify a single target. Specify the exact employer, role and bullet number or paste the current wording. Nothing changed." };

/** Say what is missing rather than asking the user to repeat the whole request. */
function noSingleMatch(candidates: ReturnType<typeof rows>, op: EditRequest["operations"][number], at: number): { error: string; choose?: RoleChoice } {
  const [row] = candidates;
  if (!row || !op.name) return unclear;
  const item = row.section === "skills" ? "item" : "bullet";
  if (candidates.length > 1) {
    const roles = [...new Set(candidates.flatMap(r => r.role ? [r.role] : []))];
    return roles.length === candidates.length
      ? { error: `You have ${candidates.length} entries for ${row.name}: ${roles.join(", ")}. Which one should I edit? Nothing changed.`, choose: { op: at, roles } } : unclear;
  }
  if (!op.position) return unclear;
  const current = row.items[op.position - 1];
  if (!current) return { error: `${row.name} has ${row.items.length} ${item}${row.items.length === 1 ? "" : "s"}, so I couldn't find ${item} ${op.position}. Which one should I edit? Nothing changed.` };
  return op.from
    ? { error: `I couldn't find “${op.from}” in ${row.name} ${item} ${op.position}. It currently says: “${current}” Which words should I replace? Nothing changed.` }
    : unclear;
}

/** Model output supplies selectors, never document IDs, expected values or executable patches. */
export function planIntent(cv: CVData, request: EditRequest, turns: string[], proposal?: CVData, earlier: readonly string[] = []): Resolution {
  const steps: MultiStep[] = [];
  const all = rows(cv);
  const proposedRows = proposal && rows(proposal);
  const changed = new Set<string>();
  if (proposal) {
    for (const field of ["title", "summary"] as const) {
      if (proposal.basics[field] !== cv.basics[field]) changed.add(`basics:${field}`);
    }
    for (const row of all) {
      const next = proposedRows?.find(r => r.section === row.section && r.id === row.id);
      if (!next || next.items.length !== row.items.length) return unclear;
      row.items.forEach((item, i) => {
        if (next.items[i] !== item) changed.add(`${row.section}:${row.id}:${i}`);
      });
    }
  }
  const text = turns.join("\n");
  const supplied = (s: string) => userSupplied(s, turns);
  const topic = rows(cv).some(r => r.name && mentions(r.name, text)) ? null : talkedAbout(all, earlier);
  for (const [at, op] of request.operations.entries()) {
    const { value, action, field, section } = op;
    let original: string;
    let base: string;
    let replace: (next: string) => AtomicCvEdit;
    if (proposal && ["append", "move", "remove"].includes(action)) return unclear;
    if (section === "basics") {
      if (!field || !["set", "rewrite", "replace", "augment"].includes(action)) return unclear;
      if (proposal && !changed.delete(`basics:${field}`)) return unclear;
      original = cv.basics[field] ?? "";
      base = proposal?.basics[field] ?? original;
      replace = next => ({ kind: "set-field", section, field, expectedValue: original, value: next });
    } else {
      const list = section === "skills" ? { section, list: "items" } as const : { section, list: "highlights" } as const;
      const candidates = all.filter(r => r.section === section && (!op.name || key(r.name) === key(op.name)) &&
        (!op.role || key(r.role ?? "") === key(op.role)));
      if (op.name && !key(text).includes(key(op.name)) && key(op.name) !== topic && !proposal && !(op.from && supplied(op.from))) return unclear;
      if (!op.name && !proposal && (!op.from || !supplied(op.from))) return unclear;
      if (op.role && !proposal && !key(text).includes(key(op.role)) &&
        all.filter(r => r.section === section && key(r.name) === key(op.name ?? "")).length > 1) return noSingleMatch(all.filter(r => r.section === section && key(r.name) === key(op.name ?? "")), op, at);
      if (action === "append") {
        const [row] = candidates;
        if (candidates.length > 1) return noSingleMatch(candidates, op, at);
        if (candidates.length !== 1 || !op.name || !value || !supplied(value)) return unclear;
        steps.push({ edit: { kind: "list-item", action, ...list, entryId: row.id, value } });
        continue;
      }
      if (!op.position && !op.from) return unclear;
      const matches = candidates.flatMap(row => {
        const proposed = proposedRows?.find(r => r.section === section && r.id === row.id);
        return row.items.flatMap((item, index) => {
          if (op.position && op.position !== index + 1) return [];
          const current = proposed?.items[index] ?? item;
          if (op.from && !key(current).includes(key(op.from))) return [];
          return [{ row, index, item, current }];
        });
      });
      if (matches.length !== 1) return proposal ? unclear : noSingleMatch(candidates, op, at);
      const [{ row, index, item, current }] = matches;
      if (proposal && !changed.delete(`${section}:${row.id}:${index}`)) return unclear;
      if (!proposal && request.operations.length === 1) {
        const number = /\b(?:bullet(?:\s+point|in)?|achievement)\s*#?\s*(\d+)\b/i.exec(turns.at(-1) ?? "");
        if (number && Number(number[1]) !== index + 1) return unclear;
        // A short bullet counts only when it is everything after a colon, quote or line break.
        const quoted = (turns.at(-1) ?? "").split(/:\s|["“”\n]/).slice(1).map(key);
        const pasted = all.flatMap(r => r.items.filter(s => s.length >= 20 ? key(text).includes(key(s)) : quoted.includes(key(s))));
        if (pasted.length && !pasted.includes(item)) {
          return { error: `The wording you pasted is “${pasted[0]}”, but ${row.name} ${section === "skills" ? "item" : "bullet"} ${index + 1} says “${item}”. Which one should I edit? Nothing changed.` };
        }
      }
      const target = { kind: "list-item" as const, ...list, entryId: row.id, index, expectedValue: item };
      if (action === "remove") { steps.push({ edit: { ...target, action } }); continue; }
      if (action === "move") {
        if (!op.to || op.to > row.items.length) return unclear;
        steps.push({ edit: { ...target, action, toIndex: op.to - 1 } });
        continue;
      }
      original = item;
      base = current;
      replace = next => ({ ...target, action: "replace", value: next });
    }
    if (value && !supplied(value)) {
      return { error: "I couldn't verify the new wording. Please provide the exact facts or text to use." };
    }
    if (action === "rewrite" || action === "augment") {
      if (action === "augment" && (!value || base.includes(value))) return unclear;
      const plan = evidencePlan(action === "augment" ? "augment" : "polish", base, replace,
        action === "augment" ? value : turns.join("\n").slice(-1000));
      if (plan.kind !== "edit") return unclear;
      steps.push({ plan, footprint: replace(base) });
    } else {
      if (!value || !supplied(value)) return unclear;
      const next = op.from ? swapWording(base, op.from, value) : value;
      if (!next || next === original) return unclear;
      steps.push({ edit: replace(next) });
    }
  }
  if (changed.size) return { error: "Please specify all the proposed edits to keep, or cancel the proposal and start again." };
  const edits = steps.map(s => "edit" in s ? s.edit : s.footprint);
  if (!edits.every(isAtomicCvEdit) || !independentCvEdits(edits)) {
    return { error: "Those changes overlap. Please request one change at a time." };
  }
  return { plan: { before: cv, steps, paid: steps.filter(s => "plan" in s).length } };
}
