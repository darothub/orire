import type { CVData } from "@/lib/cv/schema";
import { validateEvidenceRewrite } from "@/lib/occ/evidenceRewrite";
import { applyCvEdit, isCvEdit, type CvEdit } from "./structuredCvEdit";

type BulletTarget = { section: "experience" | "projects"; entryId: string; ref: number; index: number; expectedValue: string };
type Scope = { kind: "bullet"; target: BulletTarget } | { kind: "clarify" } | { kind: "general" };
const bullet = /\b(?:bullet(?:\s+point)?|bulletin)s?\b/i;
const singular = /\b(?:bullet(?:\s+point)?(?!\s+points\b)|bulletin)\b/i;
const normalize = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const ordinals = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];

function entries(cv: CVData) {
  return [
    ...cv.experience.map((entry, ref) => ({ section: "experience" as const, ref, entry, name: entry.company })),
    ...cv.projects.map((entry, ref) => ({ section: "projects" as const, ref, entry, name: entry.name })),
  ];
}

function named(name: string, text: string) {
  const pattern = normalize(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return pattern.length >= 2 && new RegExp("(?:^|[^\\p{L}\\p{N}])" + pattern + "(?:$|[^\\p{L}\\p{N}])", "u").test(normalize(text));
}

/** Resolve one exact existing bullet. Never infer an employer from array order,
 * or convert an unresolved singular request into an entire-section rewrite. */
export function resolveBulletScope(cv: CVData, instruction: string, previousInstruction?: string): Scope {
  if (!bullet.test(instruction)) {
    if (previousInstruction && /^(?:please\s+)?(?:make (?:it|that|this)|try again|shorten|expand|more|less)\b/i.test(instruction.trim())) {
      const prior = resolveBulletScope(cv, previousInstruction);
      if (prior.kind !== "general") return prior;
    }
    return { kind: "general" };
  }
  if (!singular.test(instruction) && /\b(?:all|every)\b/i.test(instruction)) return { kind: "general" };
  if (/\b(?:add|append|insert|delete|remove|move|merge|never)\b|\b(?:do not|don't)\b/i.test(instruction)) return { kind: "clarify" };
  const rows = entries(cv);
  const quoted = [...instruction.matchAll(/["“]([^"”]+)["”]/g)].map(m => normalize(m[1]));
  const known = rows.filter(r => named(r.name, instruction));
  const candidates = known.length ? known : /\bprojects?\b/i.test(instruction) ? rows.filter(r => r.section === "projects")
    : /\b(?:experience|employment|employer)\b/i.test(instruction) ? rows.filter(r => r.section === "experience") : rows;
  const targets: BulletTarget[] = [];
  const exactText = rows.flatMap(row => row.entry.highlights.filter(value => value.trim().length >= 10 && normalize(instruction).includes(normalize(value))));
  if (quoted.length || instruction.includes(":") || exactText.length) {
    const texts = quoted.length ? quoted : instruction.includes(":") ? [normalize(instruction.slice(instruction.indexOf(":") + 1))] : exactText.map(normalize);
    for (const row of candidates) row.entry.highlights.forEach((value, index) => {
      if (value.trim() && texts.includes(normalize(value))) targets.push({ section: row.section, entryId: row.entry.id, ref: row.ref, index, expectedValue: value });
    });
  } else {
    const ordinal = new RegExp("\\b(" + ordinals.join("|") + "|last|\\d+(?:st|nd|rd|th))\\s+(?:bullet(?:\\s+point)?|bulletin)\\b", "i").exec(instruction);
    const number = /\b(?:bullet(?:\s+point)?|bulletin)\s*#?\s*(\d+)\b/i.exec(instruction);
    if (!ordinal && !number || !known.length && /\b(?:at|under|for|of)\s+\S+/i.test(instruction)) return { kind: "clarify" };
    const position = ordinal?.[1].toLowerCase();
    const index = number ? Number(number[1]) - 1 : position === "last" ? -1 : /^\d/.test(position ?? "") ? parseInt(position!, 10) - 1 : ordinals.indexOf(position ?? "");
    if (candidates.length !== 1 || index < -1 || (number && index < 0) || /\b(?:and|or)\s+(?:the\s+)?(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last|#?\d+)\b/i.test(instruction)) return { kind: "clarify" };
    const row = candidates[0];
    const actual = position === "last" ? row.entry.highlights.length - 1 : index;
    const value = row.entry.highlights[actual];
    if (value?.trim()) targets.push({ section: row.section, entryId: row.entry.id, ref: row.ref, index: actual, expectedValue: value });
  }
  return targets.length === 1 ? { kind: "bullet", target: targets[0] } : { kind: "clarify" };
}

/** Keep the full context but isolate the target list on the provider input.
 * The provider's ref still refers to the same entry in the original document. */
export function focusedBulletInput(cv: CVData, target: BulletTarget): CVData {
  const copy = structuredClone(cv);
  copy[target.section][target.ref].highlights = [target.expectedValue];
  return copy;
}

/** Never treat a shortened list as a wholesale replacement. Only one explicit
 * model rewrite for the selected entry can become a guarded edit. */
export function bulletRewriteEdit(target: BulletTarget, patch: Record<string, unknown>): CvEdit | null {
  const list = patch[target.section];
  if (!Array.isArray(list)) return null;
  const matches = list.filter(entry => entry && typeof entry === "object" && entry.ref === target.ref);
  if (matches.length !== 1 || !Array.isArray(matches[0].highlights) || matches[0].highlights.length !== 1) return null;
  const value = validateEvidenceRewrite(target.expectedValue, matches[0].highlights[0]);
  if (!value || value === target.expectedValue) return null;
  return { kind: "list-item", section: target.section, entryId: target.entryId, list: "highlights",
    action: "replace", index: target.index, expectedValue: target.expectedValue, value };
}

type ExplicitRequest = { kind: "edit"; edit: CvEdit } | { kind: "clarify" } | { kind: "none" };

/** User-supplied wording/facts, not generated claims. Require an exact named
 * entry and explicit value; no fuzzy association or guessed field. */
export function explicitCvEdit(cv: CVData, instruction: string): ExplicitRequest {
  const text = instruction.trim().replace(/^(?:please |can you |could you )/i, "");
  const append = /^(?:add|append|insert)\s+(?:(?:a|new|another)\s+)*(?:bullet(?:\s+point)?|bulletin)\s+(?:to|for|under)\s+(.+?)\s*:\s*([\s\S]+)$/i.exec(text);
  if (append) {
    const label = normalize(append[1]);
    const rows = entries(cv).filter(r => normalize(r.name) === label);
    if (rows.length !== 1) return { kind: "clarify" };
    return checked({ kind: "list-item", section: rows[0].section, entryId: rows[0].entry.id,
      list: "highlights", action: "append", value: append[2].trim() });
  }
  const skill = /^add\s+(?:a\s+)?(?:new\s+)?skill\s+to\s+(.+?)\s*:\s*([\s\S]+)$/i.exec(text);
  if (skill) {
    const groups = cv.skills.filter(group => normalize(group.category) === normalize(skill[1]));
    if (groups.length !== 1 || groups[0].items.some(item => normalize(item) === normalize(skill[2]))) return { kind: "clarify" };
    return checked({ kind: "list-item", section: "skills", entryId: groups[0].id, list: "items", action: "append", value: skill[2].trim() });
  }
  const field = /^(?:set|change|update|replace)\s+(education|project|experience|skill group|certification|contact link)\s+(.+?)\s+(institution|degree|field|details|name|role|company|location|start date|end date|issuer|date|url|category|label)\s+(?:to|with)\s+([\s\S]+)$/i.exec(text);
  if (field) {
    const [, label, name, key, value] = field;
    const section = ({ education: "education", project: "projects", experience: "experience", "skill group": "skills", certification: "certifications", "contact link": "links" } as const)[label.toLowerCase() as "education" | "project" | "experience" | "skill group" | "certification" | "contact link"];
    const list = section === "links" ? cv.basics.links : cv[section];
    const displayKey = ({ education: "institution", projects: "name", experience: "company", skills: "category", certifications: "name", links: "label" } as const)[section];
    const matches = list.filter(entry => normalize(String((entry as unknown as Record<string, unknown>)[displayKey])) === normalize(name));
    if (matches.length !== 1) return { kind: "clarify" };
    const property = key.toLowerCase().replace(/ (\w)/g, (_, c: string) => c.toUpperCase());
    const entry = matches[0] as unknown as Record<string, unknown>;
    return checked({ kind: section === "links" ? "set-link" : "set-field",
      ...(section === "links" ? {} : { section }), entryId: entry.id, field: property, expectedValue: entry[property] ?? "", value: value.trim() });
  }
  return { kind: "none" };
}

function checked(value: unknown): ExplicitRequest {
  return isCvEdit(value) ? { kind: "edit", edit: value } : { kind: "clarify" };
}

/** Reuse the mutation boundary for draft previews and approvals. */
export function previewScopedEdit(cv: CVData, edit: CvEdit): CVData | null {
  const result = applyCvEdit({ data: cv, template: "" }, edit);
  return result.ok ? result.content.data : null;
}
