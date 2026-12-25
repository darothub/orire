import type { CVData } from "@/lib/cv/schema";
import { validScopedRewrite, type ScopedRewriteRequest } from "@/lib/ai/scopedRewrite";
import { quotedReplacement } from "./copilotTask";
import { isAtomicCvEdit, type AtomicCvEdit } from "./structuredCvEdit";

export type EvidencePlan = { kind: "edit"; request: ScopedRewriteRequest; makeEdit: (value: string) => AtomicCvEdit | null };
export type EvidenceResolution = EvidencePlan | { kind: "clarify"; message: string } | { kind: "none" };
const normalize = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
const unquote = (value: string) => value.trim().replace(/^["“](.*)["”]$/, "$1");
const equalName = (a: string, b: string) => normalize(a) === normalize(unquote(b));
const clarify = (message: string): EvidenceResolution => ({ kind: "clarify", message });
const none: EvidenceResolution = { kind: "none" };
const verbs = "(?:improve|refine|rewrite|polish|format|rephrase|revise|shorten)";
const wording = (s: string) => s.trim();
const distinct = (list: string[], value: string) => !list.some(item => normalize(item) === normalize(value));
export function evidencePlan(mode: ScopedRewriteRequest["mode"], evidence: string, make: (value: string) => unknown, addition?: string): EvidenceResolution {
  const request: ScopedRewriteRequest = mode === "augment" ? { mode, evidence, addition: addition ?? "" }
    : mode === "polish" ? { mode, evidence, instruction: addition ?? "" } : { mode, evidence };
  if (!validScopedRewrite(request)) return clarify("That field is empty or the supplied evidence is too short or long. Provide the exact facts or wording first.");
  return {
    kind: "edit", request,
    makeEdit: value => { const edit = make(value); return isAtomicCvEdit(edit) ? edit : null; },
  };
}

const lead = /^(?:(?:i(?:'d| would)?\s+(?:like|want|need)\s+(?:you\s+)?to|please|can you|could you|would you|help me)\s+)*/i;
const augmentRequest = /^(?:change|update|edit|improve|rewrite|revise|modify|amend|tweak|enhance|strengthen|refine)\b[\s\S]*?\b(?:bullet(?:\s+point)?|bulletin)\b[\s\S]*?\b(?:include|mention|incorporate|add|reflect|highlight)\s*:?\s*["“]([^"”]{3,500})["”]/i;
export const mentions = (name: string, text: string) => {
  const pattern = normalize(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return pattern.length >= 2 && new RegExp("(?:^|[^\\p{L}\\p{N}])" + pattern + "(?:$|[^\\p{L}\\p{N}])", "u").test(normalize(text));
};

/** "Change the bullet at X to include \"facts\"" adds the user's own facts to
 * one exact existing bullet, identified by its pasted text or number. */
function resolveBulletAddition(cv: CVData, instruction: string): EvidenceResolution {
  const text = instruction.trim().replace(lead, "");
  const match = augmentRequest.exec(text);
  // "X instead of Y" replaces words; it is not an addition.
  if (!match || quotedReplacement(text)) return none;
  const addition = match[1].trim();
  // Search for the existing bullet outside the quoted addition.
  const rest = normalize(text.replace(match[0], match[0].slice(0, -(match[1].length + 2))));
  const rows = [
    ...cv.experience.map(entry => ({ section: "experience" as const, label: entry.company, entry })),
    ...cv.projects.map(entry => ({ section: "projects" as const, label: entry.name, entry })),
  ].filter(row => row.label.trim());
  const named = rows.filter(row => mentions(row.label, text));
  const candidates = named.length ? named : rows;
  const number = /\b(?:bullet(?:\s+point)?|bulletin)\s*#?\s*(\d+)\b/i.exec(text);
  const targets = candidates.flatMap(row => row.entry.highlights.flatMap((value, index) =>
    value.trim().length >= 10 && rest.includes(normalize(value)) ? [{ row, index, value }] : []));
  if (!targets.length && named.length === 1) {
    const list = named[0].entry.highlights;
    const index = number ? Number(number[1]) - 1 : list.filter(v => v.trim()).length === 1 ? list.findIndex(v => v.trim()) : -1;
    if (list[index]?.trim()) targets.push({ row: named[0], index, value: list[index] });
  }
  if (targets.length !== 1) {
    return clarify("Which bullet should include that? Paste the exact existing bullet after your request, or name the employer or project and bullet number (for example: Change bullet 2 at " + (named[0]?.label || rows[0]?.label || "Employer") + " to include \"" + addition + "\"). No CV changes were made.");
  }
  const { row, index, value } = targets[0];
  if (normalize(value).includes(normalize(addition))) return clarify("That bullet already includes those words. No CV changes were made.");
  return evidencePlan("augment", value, next => ({ kind: "list-item", section: row.section, entryId: row.entry.id, list: "highlights", action: "replace", index, expectedValue: value, value: next }), addition);
}

/** Resolve the target from an explicit name, never from model output. A
 * clarification reply is self-contained, so evidence cannot be applied to a
 * different draft or silently treated as a follow-up to an old conversation. */
export function resolveEvidenceEdit(cv: CVData, instruction: string): EvidenceResolution {
  const addition = resolveBulletAddition(cv, instruction);
  if (addition.kind !== "none") return addition;
  const text = instruction.trim().replace(/^(?:please |can you |could you )/i, "");
  const rows = [
    ...cv.experience.map(entry => ({ section: "experience" as const, label: entry.company, entry })),
    ...cv.projects.map(entry => ({ section: "projects" as const, label: entry.name, entry })),
  ];
  const draft = /^(?:draft|generate|suggest|write|create)\s+(?:(?:a|new|another)\s+)*(?:bullet(?: point|in)?|achievement)(?:\s+(?:for|to|under|at)\s+([^:]+?))?(?:\s*:\s*([\s\S]+))?$/i.exec(text);
  // Add without exact wording is a request to collect evidence, not invent it.
  const add = /^(?:add|append|insert)\s+(?:(?:a|new|another)\s+)*(?:bullet(?: point|in)?|achievement)(?:\s+(?:for|to|under|at)\s+([^:]+?))?$/i.exec(text);
  if (draft || add) {
    const name = (draft ?? add)?.[1]?.trim();
    const matches = name ? rows.filter(row => equalName(row.label, name)) : [];
    if (matches.length !== 1) {
      const options = [...new Set(rows.map(row => row.label).filter(Boolean))].slice(0, 8);
      return clarify("Which experience or project should receive the new bullet? Use its exact name" + (options.length ? " (for example: " + options.join(", ") + ")" : "") + ". Then reply: Draft bullet for NAME: your confirmed achievement facts.");
    }
    const row = matches[0];
    const evidence = draft?.[2]?.trim();
    if (!evidence) return clarify("What did you actually do at " + row.label + "? Include the action, tools, outcome and any figures only if you know them. Reply: Draft bullet for " + row.label + ": your confirmed facts.");
    if (!distinct(row.entry.highlights, evidence)) return clarify("That evidence already appears as a bullet. Ask to improve the existing bullet instead.");
    return evidencePlan("achievement", evidence, value => distinct(row.entry.highlights, value)
      ? { kind: "list-item", section: row.section, entryId: row.entry.id, list: "highlights", action: "append", value } : null);
  }

  // Key factual fields permit formatting only. Dates, URLs, contact identity
  // and qualification creation remain explicit user-authored corrections.
  const skill = new RegExp("^" + verbs + "\\s+(?:the\\s+)?skill\\s+(.+?)\\s+(?:in|under|from)\\s+(.+)$", "i").exec(text);
  if (skill) {
    const groups = cv.skills.filter(g => equalName(g.category, skill[2]));
    if (groups.length !== 1) return clarify("Name exactly one existing skill group and skill. Example: Format skill Java in Backend.");
    const group = groups[0];
    const indices = group.items.flatMap((v, i) => equalName(v, skill[1]) ? [i] : []);
    if (indices.length !== 1) return clarify("That skill is missing or ambiguous. Specify one exact existing skill.");
    const index = indices[0];
    const evidence = group.items[index];
    return evidencePlan("format", evidence, value => distinct(group.items.filter((_, i) => i !== index), value)
      ? { kind: "list-item", section: "skills", entryId: group.id, list: "items", action: "replace", index, expectedValue: evidence, value } : null);
  }
  const field = new RegExp("^" + verbs + "\\s+(?:the\\s+)?(education|certification|project|skill group|contact link)\\s+(.+)$", "i").exec(text);
  if (field && !/\bbullet(?: point|in)?s?\b/i.test(field[2])) {
    const type = field[1].toLowerCase();
    const definitions = {
      education: { rows: cv.education, name: "institution", fields: ["institution", "degree", "field", "details"], defaultField: "details" },
      certification: { rows: cv.certifications, name: "name", fields: ["name", "issuer"], defaultField: "name" },
      project: { rows: cv.projects, name: "name", fields: ["name", "role"], defaultField: "" },
      "skill group": { rows: cv.skills, name: "category", fields: ["category"], defaultField: "category" },
      "contact link": { rows: cv.basics.links, name: "label", fields: ["label"], defaultField: "label" },
    } as const;
    const def = definitions[type as keyof typeof definitions];
    const candidates = def.rows.flatMap(row => {
      const r = row as unknown as Record<string, unknown>;
      const name = String(r[def.name]);
      return def.fields.flatMap(key => equalName(name + " " + key, field[2]) || key === def.defaultField && equalName(name, field[2])
        ? [{ r, key }] : []);
    });
    if (candidates.length !== 1) return clarify("Name one exact " + type + " and field (" + def.fields.join(", ") + "). For a project bullet, specify the project and bullet number.");
    const { r, key } = candidates[0];
    const evidence = typeof r[key] === "string" ? wording(r[key]) : "";
    const expectedValue = typeof r[key] === "string" ? r[key] : "";
    const section = ({ education: "education", certification: "certifications", project: "projects", "skill group": "skills" } as Record<string, string>)[type];
    return evidencePlan(key === "details" ? "wording" : "format", evidence, value => type === "contact link"
      ? { kind: "set-link", entryId: r.id, field: key, expectedValue, value }
      : { kind: "set-field", section, entryId: r.id, field: key, expectedValue, value });
  }
  // Singular but unidentifiable requests cannot fall through to broad edits.
  if (new RegExp("^" + verbs + "\\s+(?:my\\s+|the\\s+|this\\s+)?(?:education|certification|skill|contact link)\\b", "i").test(text)) {
    return clarify("Which existing item should I refine? Specify the exact entry and field, or skill and group. No CV changes were made.");
  }
  return none;
}
