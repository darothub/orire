import type { CVData } from "@/lib/cv/schema";
import { evidencePlan, resolveEvidenceEdit, type EvidencePlan, type EvidenceResolution } from "./evidenceScopedEdit";
import { explicitCvEdit, previewScopedEdit, resolveBulletScope } from "./scopedRefine";
import { independentCvEdits, isAtomicCvEdit, MAX_CV_EDIT_BATCH, type AtomicCvEdit } from "./structuredCvEdit";
import { studioRequest } from "./copilotTask";
import { findCrossEntryAchievementCandidates } from "./crossEntryAchievements";

const normalize = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const equal = (a: string, b: string) => normalize(a) === normalize(b.replace(/^["“](.*)["”]$/, "$1"));
type Row = { section: "experience" | "projects"; id: string; name: string; label: string; highlights: string[] };
function rows(cv: CVData): Row[] {
  return [
    ...cv.experience.map(e => ({ section: "experience" as const, id: e.id, name: e.company,
      label: [e.company, e.role, [e.startDate, e.endDate].filter(Boolean).join("–")].filter(Boolean).join(" · "), highlights: e.highlights })),
    ...cv.projects.map(p => ({ section: "projects" as const, id: p.id, name: p.name,
      label: [p.name, p.role, "Project"].filter(Boolean).join(" · "), highlights: p.highlights })),
  ].filter(row => !!row.name && !!row.id);
}
type Target = { type: "achievement"; section: Row["section"]; id: string } |
  { type: "rewrite"; edit: AtomicCvEdit; evidence: string; mode: "wording" | "format" } |
  { type: "remove"; edit: AtomicCvEdit };
export type GuidedChoice = { label: string; name: string; target: Target };
export type GuidedEdit =
  | { phase: "choose"; before: CVData; choices: GuidedChoice[]; question: string; evidence?: string }
  | { phase: "evidence"; before: CVData; choice: GuidedChoice };
export type GuidedStart = { kind: "guided"; state: GuidedEdit; message: string } | { kind: "message"; message: string } | { kind: "none" };
const nothing: GuidedStart = { kind: "none" };

function choicesState(cv: CVData, choices: GuidedChoice[], question: string, evidence?: string): GuidedStart {
  if (!choices.length) return { kind: "message", message: "No matching existing items were found. Name an entry from your CV or add one first." };
  const visible = choices.slice(0, 12);
  return { kind: "guided", state: { phase: "choose", before: cv, choices: visible, question, evidence },
    message: question + (choices.length > visible.length ? " Showing the first 12; name another entry in a new request to narrow the list." : "") };
}
export function evidenceQuestion(choice: GuidedChoice) {
  return "What did you actually accomplish in " + choice.label + "? Tell me your confirmed facts: the action, tools, outcome and any figures you know.";
}
export function guidedChoice(state: Extract<GuidedEdit, { phase: "choose" }>, reply: string): GuidedChoice | null {
  const num = /^(?:option\s+|#)?(\d+)[.!]?$/i.exec(reply.trim());
  if (num) return state.choices[Number(num[1]) - 1] ?? null;
  const ordinal = ["first", "second", "third", "fourth", "fifth"].indexOf(normalize(reply).replace(/^the /, "").replace(/[.!]$/, ""));
  if (ordinal >= 0) return state.choices[ordinal] ?? null;
  const matching = state.choices.filter(c => equal(c.label, reply) || equal(c.name, reply));
  return matching.length === 1 ? matching[0] : null;
}

function rewriteChoice(label: string, name: string, edit: AtomicCvEdit, evidence: string, mode: "wording" | "format"): GuidedChoice {
  return { label, name, target: { type: "rewrite", edit, evidence, mode } };
}
/** A selected option contains the stable entry ID and source value. This
 * avoids guessing between two jobs at the same employer or equal bullet text. */
export function planGuidedChoice(cv: CVData, choice: GuidedChoice, evidence?: string): EvidenceResolution {
  const target = choice.target;
  if (target.type === "achievement") {
    const matches = rows(cv).filter(r => r.section === target.section && r.id === target.id);
    if (matches.length !== 1 || !evidence?.trim() || matches[0].highlights.some(v => equal(v, evidence))) return { kind: "clarify", message: "Provide new confirmed facts for this exact entry." };
    return evidencePlan("achievement", evidence.trim(), value => matches[0].highlights.some(v => equal(v, value)) ? null :
      { kind: "list-item", section: target.section, entryId: target.id, list: "highlights", action: "append", value });
  }
  if (target.type === "rewrite") {
    // The chosen edit was created from the current immutable draft; verify
    // the expected source via the deterministic validator on the eventual value.
    return evidencePlan(target.mode, target.evidence, value => {
      const edit = target.edit;
      if (edit.kind === "list-item" && edit.section === "skills" && edit.action === "replace") {
        const group = cv.skills.find(g => g.id === edit.entryId);
        if (!group || group.items.some((item, index) => index !== edit.index && equal(item, value))) return null;
      }
      const updated = { ...edit, value };
      return isAtomicCvEdit(updated) ? updated : null;
    });
  }
  return { kind: "none" };
}

function bulletChoices(cv: CVData, instruction: string): GuidedChoice[] {
  const all = rows(cv);
  const known = all.filter(r => normalize(instruction).includes(normalize(r.name)));
  const narrowed = known.length ? known : /\bproject\b/i.test(instruction) ? all.filter(r => r.section === "projects") : all;
  const requested = /\b(?:bullet(?: point|in)?)\s*#?(\d+)\b/i.exec(instruction);
  return narrowed.flatMap(r => r.highlights.flatMap((value, index) => !value.trim() || requested && index !== Number(requested[1]) - 1 ? [] :
    [rewriteChoice(r.label + " · bullet " + (index + 1) + ": " + value, value,
      { kind: "list-item", section: r.section, entryId: r.id, list: "highlights", action: "replace", index, expectedValue: value, value }, value, "wording")]));
}

function fieldChoices(cv: CVData, text: string): GuidedChoice[] {
  if (/\beducation\b/i.test(text)) return cv.education.flatMap(e => ([
    ["degree", e.degree, "format"], ["details", e.details, "wording"], ["field", e.field, "format"], ["institution", e.institution, "format"],
  ] as const).flatMap(([field, value, mode]) => value?.trim() ? [rewriteChoice(e.institution + " · " + field + ": " + value, e.institution + " " + field,
    { kind: "set-field", section: "education", entryId: e.id, field, expectedValue: value, value }, value, mode)] : []));
  if (/\bcertification\b/i.test(text)) return cv.certifications.flatMap(e => ([
    ["name", e.name], ["issuer", e.issuer],
  ] as const).flatMap(([field, value]) => value?.trim() ? [rewriteChoice(e.name + " · " + field + ": " + value, e.name + " " + field,
    { kind: "set-field", section: "certifications", entryId: e.id, field, expectedValue: value, value }, value, "format")] : []));
  if (/\bskill group\b/i.test(text)) return cv.skills.map(e => rewriteChoice(e.category, e.category, { kind: "set-field", section: "skills", entryId: e.id, field: "category", expectedValue: e.category, value: e.category }, e.category, "format"));
  if (/\bskill\b/i.test(text)) return cv.skills.flatMap(e => e.items.map((value, index) => rewriteChoice(e.category + " · " + value, value, { kind: "list-item", section: "skills", entryId: e.id, list: "items", action: "replace", index, expectedValue: value, value }, value, "format")));
  if (/\bcontact link\b/i.test(text)) return cv.basics.links.map(e => rewriteChoice(e.label + " · label", e.label, { kind: "set-link", entryId: e.id, field: "label", expectedValue: e.label, value: e.label }, e.label, "format"));
  if (/\bproject\b/i.test(text)) return cv.projects.flatMap(e => ([["name", e.name], ["role", e.role]] as const).flatMap(([field, value]) => value?.trim() ?
    [rewriteChoice(e.name + " · " + field + ": " + value, e.name + " " + field,
      { kind: "set-field", section: "projects", entryId: e.id, field, expectedValue: value, value }, value, "format")] : []));
  return [];
}

/** Similarity is a candidate finder, not proof of equivalence or permission
 * to delete facts. Both values are presented, and the user explicitly chooses. */
const tokens = (s: string) => new Set(normalize(s).match(/[\p{L}\p{N}]+(?:[+#.-][\p{L}\p{N}]+)*[+#]*/gu) ?? []);
function similarity(a: string, b: string) {
  if (equal(a, b)) return 1;
  const left = tokens(a), right = tokens(b);
  if (!left.size || !right.size) return 0;
  let overlap = 0;
  for (const word of left) if (right.has(word)) overlap++;
  return overlap / new Set([...left, ...right]).size;
}
function duplicateReview(cv: CVData, text: string): GuidedStart {
  const req = /^(?:find|review|check)\s+(?:similar|duplicate|near-duplicate)\s+(bullets|skills)\s+(?:in|under|from)\s+(.+)$/i.exec(text);
  if (!req) {
    if (!/^(?:find|review|check)\s+(?:similar|duplicate|near-duplicate)\s+(?:achievements|bullets)\s+across\s+(?:entries|experience|projects|my cv)$/i.test(text)) return nothing;
    const matches = findCrossEntryAchievementCandidates(cv);
    if (!matches.length) return { kind: "message", message: "No strong cross-entry similarity candidates were found. Nothing was changed." };
    const make = (keep: typeof matches[number]["first"], remove: typeof matches[number]["second"], pairIndex: number): GuidedChoice => ({
      label: "Candidate " + pairIndex + " · Keep " + keep.label + ": " + keep.text + " · Remove " + remove.label + ": " + remove.text,
      name: "Candidate " + pairIndex + " keep " + keep.label,
      target: { type: "remove", edit: { kind: "list-item", section: remove.section, entryId: remove.entryId, list: "highlights", action: "remove", index: remove.index, expectedValue: remove.text } },
    });
    const choices = matches.flatMap((pair, index) => [
      make(pair.first, pair.second, index + 1), make(pair.second, pair.first, index + 1),
    ]);
    return choicesState(cv, choices,
      "Possible cross-entry duplicates, not proven duplicates. Compare employer, role, dates, metrics and evidence in each pair. Choose a specific removal only when both claims are truly identical, or cancel. Nothing is removed automatically.");
  }
  const skills = req[1].toLowerCase() === "skills";
  const lists = skills ? cv.skills.filter(g => equal(g.category, req[2])).map(g => ({ section: "skills" as const, id: g.id, label: g.category, list: "items" as const, values: g.items }))
    : rows(cv).filter(r => equal(r.name, req[2])).map(r => ({ section: r.section, id: r.id, label: r.label, list: "highlights" as const, values: r.highlights }));
  if (lists.length !== 1) return { kind: "message", message: "Name exactly one experience, project or skill group to compare. No items were removed." };
  const row = lists[0];
  let pair: { a: number; b: number; score: number } | null = null;
  for (let a = 0; a < row.values.length; a++) for (let b = a + 1; b < row.values.length; b++) {
    const score = similarity(row.values[a], row.values[b]);
    if (score >= .65 && (!pair || score > pair.score)) pair = { a, b, score };
  }
  if (!pair) return { kind: "message", message: "No highly similar items were found in that list. Nothing was changed." };
  const { a, b } = pair;
  const choice = (keep: number, remove: number): GuidedChoice => {
    const edit = { kind: "list-item", section: row.section, entryId: row.id, list: row.list, action: "remove", index: remove, expectedValue: row.values[remove] };
    if (!isAtomicCvEdit(edit)) throw Error("Invalid duplicate target");
    return { label: "Keep " + (keep + 1) + ": " + row.values[keep] + " · Remove " + (remove + 1) + ": " + row.values[remove], name: "keep " + (keep + 1), target: { type: "remove", edit } };
  };
  return choicesState(cv, [choice(a, b), choice(b, a)], "Possible duplicate in " + row.label + ". Compare both carefully; similar wording may describe different achievements. Keep one only if they mean the same thing.");
}

export function startGuidedEdit(cv: CVData, instruction: string): GuidedStart {
  const text = instruction.trim().replace(/^(?:please |can you |could you )/i, "");
  const duplicate = duplicateReview(cv, text);
  if (duplicate.kind !== "none") return duplicate;
  const evidence = resolveEvidenceEdit(cv, text);
  if (evidence.kind === "edit") return nothing;
  const draft = /^(?:draft|generate|suggest|write|create|add|append|insert)\s+(?:(?:a|new|another)\s+)*(?:bullet(?: point|in)?|achievement)(?:\s+(?:for|to|under|at)\s+([^:]+?))?(?:\s*:\s*([\s\S]+))?$/i.exec(text);
  // Exact user-authored append is handled by explicitCvEdit.
  if (draft && !(/^(?:add|append|insert)\b/i.test(text) && !!draft[2])) {
    const all = rows(cv);
    const matches = draft[1] ? all.filter(r => equal(r.name, draft[1])) : all;
    const available = matches.length ? matches : all;
    const choices: GuidedChoice[] = available.map(r => ({ label: r.label, name: r.name, target: { type: "achievement", section: r.section, id: r.id } }));
    if (draft[1] && matches.length === 1 && !draft[2]) return { kind: "guided", state: { phase: "evidence", before: cv, choice: choices[0] }, message: evidenceQuestion(choices[0]) };
    if (draft[1] && matches.length === 1 && draft[2]) return nothing; // already specific
    return choicesState(cv, choices, "Which experience or project should receive the new achievement?", draft[2]?.trim());
  }
  if (/^(?:improve|refine|rewrite|polish|rephrase|revise|shorten)\b/i.test(text) && resolveBulletScope(cv, text).kind === "clarify" && /\bbullet(?: point|in)?\b/i.test(text)) {
    return choicesState(cv, bulletChoices(cv, text), "Which exact bullet should I improve?");
  }
  if (evidence.kind === "clarify" && /^(?:improve|refine|rewrite|polish|format|rephrase|revise|shorten)\b/i.test(text)) {
    const choices = fieldChoices(cv, text);
    if (choices.length) return choicesState(cv, choices, "Which exact field should I improve?");
  }
  return nothing;
}

/** Explicit, bounded multi-edit list. Plans are all resolved from the same
 * immutable CV before any paid request; overlapping targets fail closed. */
export type MultiStep = { edit: AtomicCvEdit } | { plan: EvidencePlan; footprint: AtomicCvEdit };
export type MultiEditPlan = { before: CVData; steps: MultiStep[]; paid: number };
export function planMultiEdit(cv: CVData, instruction: string): { kind: "none" } | { kind: "invalid"; message: string } | { kind: "ready"; plan: MultiEditPlan } {
  const input = instruction.trim();
  const explicit = /^edit list\s*:/i.test(input);
  const natural = /^(?:please\s+)?(?:make|apply|do)\s+(?:these\s+)?(?:changes|edits)\s*:/i.test(input);
  const numbered = /^(?:\d+[.)]|[-*])\s+/.test(input) && /\n\s*(?:\d+[.)]|[-*])\s+/.test(input);
  const chained = /\b(?:and then|then also)\b/i.test(input) &&
    /^(?:please\s+)?(?:set|add|remove|replace|change|update|draft|improve|rewrite)\b/i.test(input);
  if (!explicit && !natural && !numbered && !chained) return { kind: "none" };
  const body = explicit ? input.replace(/^edit list\s*:\s*/i, "") :
    natural ? input.replace(/^(?:please\s+)?(?:make|apply|do)\s+(?:these\s+)?(?:changes|edits)\s*:\s*/i, "") : input;
  const lines = body.split(/(?:;|\r?\n|\s+\b(?:and then|then also)\b\s+)/i)
    .map(s => s.trim().replace(/^(?:[-*]|\d+[.)])\s+/, "")).filter(Boolean);
  const invalid = (message: string) => ({ kind: "invalid" as const, message });
  if (lines.length < 2 || lines.length > MAX_CV_EDIT_BATCH) return invalid("Provide 2 to " + MAX_CV_EDIT_BATCH + " independent edits, one per line after Edit list:.");
  const steps: MultiStep[] = [];
  for (const line of lines) {
    const direct = explicitCvEdit(cv, line);
    const basic = studioRequest(line);
    if (direct.kind === "edit" && isAtomicCvEdit(direct.edit)) {
      if (!previewScopedEdit(cv, direct.edit)) return invalid("No safe change for: " + line);
      steps.push({ edit: direct.edit }); continue;
    }
    if (basic?.kind === "write" && basic.source === "conversation" && basic.field !== "job") {
      const edit: AtomicCvEdit = { kind: "set-field", section: "basics", field: basic.field, expectedValue: cv.basics[basic.field], value: basic.value };
      if (!previewScopedEdit(cv, edit)) return invalid("No safe change for: " + line);
      steps.push({ edit }); continue;
    }
    let p = resolveEvidenceEdit(cv, line);
    if (p.kind === "none") {
      const focus = resolveBulletScope(cv, line);
      if (focus.kind === "bullet") {
        const { target } = focus;
        p = evidencePlan("wording", target.expectedValue, value => ({ kind: "list-item", section: target.section, entryId: target.entryId, list: "highlights", action: "replace", index: target.index, expectedValue: target.expectedValue, value }));
      }
    }
    if (p.kind !== "edit") return invalid("Specify a single supported target and any confirmed facts for: " + line);
    const footprint = p.makeEdit(p.request.evidence);
    if (!footprint) return invalid("That evidence or target is ambiguous: " + line);
    steps.push({ plan: p, footprint });
  }
  if (!independentCvEdits(steps.map(step => "edit" in step ? step.edit : step.footprint))) return invalid("Some edits overlap. Split those into separate requests so the targets cannot shift.");
  return { kind: "ready", plan: { before: cv, steps, paid: steps.filter(step => "plan" in step).length } };
}

/** Interpret a reply only while a guided request is pending. A new task leaves
 * the pending flow; a brief acknowledgement is never achievement evidence. */
export function guidedReply(guided: GuidedEdit | null, multi: MultiEditPlan | null, value: string) {
  if (!guided && !multi) return { kind: "new" } as const;
  if (/^(?:cancel|stop|never mind|nevermind)[.!]?$/i.test(value)) return { kind: "cancel" } as const;
  if (multi && /^(?:yes|generate|confirm|prepare edits)[.!]?$/i.test(value)) return { kind: "generate", plan: multi } as const;
  if (!guided || /^(?:(?:please|can you|could you)\s+)?(?:draft|generate|suggest|write|create|add|append|insert|improve|refine|rewrite|polish|format|rephrase|revise|shorten|edit list|set|change|update|replace|remove|delete|move|merge|deduplicate|review|find|check|show|read|simulate|interview|save|export|undo|redo|compare|apply|accept|what|why|how|help)\b/i.test(value)) return { kind: "new" } as const;
  if (guided.phase === "choose") {
    const choice = guidedChoice(guided, value);
    return choice ? { kind: "choice", state: guided, choice, evidence: guided.evidence } as const :
      { kind: "message", message: "Choose one of the listed options by number or exact label, or cancel." } as const;
  }
  if (/^(?:yes|ok(?:ay)?|sure|not sure|no idea|i don['’]t know)[.!]?$/i.test(value) || /\?$/.test(value)) return { kind: "message", message: evidenceQuestion(guided.choice) } as const;
  return { kind: "choice", state: guided, choice: guided.choice, evidence: value } as const;
}

export function resolveGuidedChoice(state: GuidedEdit, choice: GuidedChoice, supplied?: string) {
  if (choice.target.type === "remove") {
    const after = previewScopedEdit(state.before, choice.target.edit);
    return after ? { kind: "confirmation", before: state.before, after, edit: choice.target.edit } as const :
      { kind: "message", message: "The selected item changed. Nothing was removed." } as const;
  }
  if (choice.target.type === "achievement" && !supplied?.trim()) {
    return { kind: "evidence", state: { phase: "evidence", before: state.before, choice } as GuidedEdit, message: evidenceQuestion(choice) } as const;
  }
  const plan = planGuidedChoice(state.before, choice, supplied);
  return plan.kind === "edit" ? { kind: "refine", plan } as const :
    { kind: "message", message: plan.kind === "clarify" ? plan.message : "Choose another item." } as const;
}
