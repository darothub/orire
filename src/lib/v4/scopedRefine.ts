import { uid, type CVData } from "@/lib/cv/schema";
import { validateEvidenceRewrite } from "@/lib/occ/evidenceRewrite";
import { quotedReplacement } from "./copilotTask";
import { applyCvEdit, isCvEdit, type CvEdit, type CvEntrySection } from "./structuredCvEdit";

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

const entryNames = { education: "education", project: "projects", experience: "experience", "skill group": "skills", certification: "certifications", "contact link": "links" } as const;
const displayKeys = { education: "institution", projects: "name", experience: "company", skills: "category", certifications: "name", links: "label" } as const;
function namedEntry(cv: CVData, section: CvEntrySection, name: string) {
  const values = section === "links" ? cv.basics.links : cv[section];
  const matches = values.filter(entry => normalize(String((entry as unknown as Record<string, unknown>)[displayKeys[section]])) === normalize(name));
  return matches.length === 1 ? matches[0] : null;
}

type ExplicitRequest = { kind: "edit"; edit: CvEdit } | { kind: "clarify"; message?: string } | { kind: "none" };

export function swapWording(value: string, from: string, to: string): string | null {
  const needle = from.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/['’]/g, "['’]").replace(/\s+/g, "\\s+");
  if (!needle || !to.trim()) return null;
  const matches = [...value.matchAll(new RegExp("(?<![\\p{L}\\p{N}])" + needle + "(?![\\p{L}\\p{N}])", "giu"))];
  if (matches.length !== 1) return null;
  const [match] = matches;
  let before = value.slice(0, match.index);
  const after = value.slice(match.index + match[0].length);
  let next = to.trim();
  if (next.endsWith(".") && after.startsWith(".")) next = next.slice(0, -1);
  // Join two past-tense actions rather than producing "by Reduced ...".
  if (/\s+by\s+$/i.test(before) && /^[A-Z][a-z]+ed\b/.test(next)) {
    before = before.replace(/\s+by\s+$/i, " and ");
    next = next[0].toLowerCase() + next.slice(1);
  }
  return before + next + after;
}

/** Swap the user's exact quoted words in one existing bullet. No model is involved. */
function replacementEdit(cv: CVData, instruction: string): ExplicitRequest {
  const pair = quotedReplacement(instruction);
  if (!pair) return { kind: "none" };
  const outside = instruction.replace(/["“][^"”]*["”]/g, " ");
  if (!bullet.test(outside) && /\b(?:summary|headline|title|skills?|education|certifications?)\b/i.test(outside)) return { kind: "none" };
  const rows = entries(cv);
  const known = rows.filter(row => row.name.trim() && named(row.name, outside));
  const number = /\b(?:bullet(?:\s+point)?|bulletin)\s*#?\s*(\d+)\b/i.exec(outside);
  const matches = (known.length ? known : rows).flatMap(row => row.entry.highlights.flatMap((value, index) => {
    if (number && index !== Number(number[1]) - 1) return [];
    const result = swapWording(value, pair.from, pair.to);
    return result ? [{ row, index, value, result }] : [];
  }));
  if (matches.length !== 1) {
    return { kind: "clarify", message: (matches.length ? "Those words appear more than once. Name the employer or project and bullet number."
      : "I couldn’t find those exact words in your CV bullets. Quote them exactly as they appear.") + " No CV changes were made." };
  }
  const { row, index, value, result } = matches[0];
  if (result === value) return { kind: "clarify", message: "That bullet already reads that way. No CV changes were made." };
  return checked({ kind: "list-item", section: row.section, entryId: row.entry.id, list: "highlights",
    action: "replace", index, expectedValue: value, value: result });
}

/** User-supplied wording/facts, not generated claims. Require an exact named
 * entry and explicit value; no fuzzy association or guessed field. */
export function explicitCvEdit(cv: CVData, instruction: string): ExplicitRequest {
  const replacement = replacementEdit(cv, instruction);
  if (replacement.kind !== "none") return replacement;
  const text = instruction.trim().replace(/^(?:please |can you |could you )/i, "");
  // A record is created only from explicit user-supplied values, never model guesses.
  // Pipe separates fields; omitted optional fields stay absent.
  const create = /^(?:add|create)\s+(?:a\s+)?(?:new\s+)?(education|project|experience|skill group|certification|contact link)\s*:\s*([\s\S]+)$/i.exec(text);
  if (create) {
    const section = entryNames[create[1].toLowerCase() as keyof typeof entryNames];
    const parts = create[2].split("|").map(part => part.trim());
    const [name, detail] = parts;
    if (!name || parts.length > 2 || parts.some(part => !part)) return { kind: "clarify" };
    const id = uid(section);
    if (section === "education") return detail ? checked({ kind: "create-entry", section, entry: { id, institution: name, degree: detail } }) : { kind: "clarify" };
    if (section === "experience") return detail ? checked({ kind: "create-entry", section, entry: { id, company: name, role: detail, highlights: [] } }) : { kind: "clarify" };
    if (section === "projects") return checked({ kind: "create-entry", section, entry: { id, name, ...(detail ? { role: detail } : {}), highlights: [] } });
    if (section === "certifications") return checked({ kind: "create-entry", section, entry: { id, name, ...(detail ? { issuer: detail } : {}) } });
    if (section === "links") return detail ? checked({ kind: "create-entry", section, entry: { id, label: name, url: detail } }) : { kind: "clarify" };
    const items = detail?.split(",").map(value => value.trim());
    return items?.length && items.every(Boolean) ? checked({ kind: "create-entry", section, entry: { id, category: name, items: [...new Set(items)] } }) : { kind: "clarify" };
  }
  const merge = /^merge\s+skill group\s+(.+?)\s+into\s+(.+)$/i.exec(text);
  if (merge) {
    const source = cv.skills.filter(group => normalize(group.category) === normalize(merge[1]));
    const target = cv.skills.filter(group => normalize(group.category) === normalize(merge[2]));
    if (source.length !== 1 || target.length !== 1) return { kind: "clarify" };
    return checked({ kind: "merge-skill-groups", sourceId: source[0].id, targetId: target[0].id,
      expectedSource: structuredClone(source[0]), expectedTarget: structuredClone(target[0]) });
  }
  const dedup = /^(?:deduplicate|remove duplicate)\s+(bullets?|skills)\s+(?:in|from|under)\s+(.+)$/i.exec(text);
  if (dedup) {
    if (dedup[1].toLowerCase() === "skills") {
      const match = cv.skills.filter(group => normalize(group.category) === normalize(dedup[2]));
      return match.length === 1 ? checked({ kind: "deduplicate-list", section: "skills", entryId: match[0].id, list: "items", expectedValues: [...match[0].items] }) : { kind: "clarify" };
    }
    const rows = entries(cv).filter(row => normalize(row.name) === normalize(dedup[2]));
    return rows.length === 1 ? checked({ kind: "deduplicate-list", section: rows[0].section, entryId: rows[0].entry.id,
      list: "highlights", expectedValues: [...rows[0].entry.highlights] }) : { kind: "clarify" };
  }
  const removeEntry = /^(?:remove|delete)\s+(education|project|experience|skill group|certification|contact link)\s+(.+)$/i.exec(text);
  if (removeEntry) {
    const section = entryNames[removeEntry[1].toLowerCase() as keyof typeof entryNames];
    const entry = namedEntry(cv, section, removeEntry[2]);
    return entry ? checked({ kind: "remove-entry", section, entryId: entry.id, expectedEntry: structuredClone(entry) }) : { kind: "clarify" };
  }
  const removeBullet = /^(?:remove|delete)\s+bullet(?: point|in)?\s+#?(\d+)\s+(?:from|at|under|in)\s+(.+)$/i.exec(text);
  const moveBullet = /^move\s+bullet(?: point|in)?\s+#?(\d+)\s+to\s+#?(\d+)\s+(?:at|under|in)\s+(.+)$/i.exec(text);
  const replaceBullet = /^(?:replace|set)\s+bullet(?: point|in)?\s+#?(\d+)\s+(?:at|under|in)\s+(.+?)\s+(?:with|to)\s+([\s\S]+)$/i.exec(text);
  if (removeBullet || moveBullet || replaceBullet) {
    const match = (removeBullet ?? moveBullet ?? replaceBullet)!;
    const label = moveBullet ? moveBullet[3] : match[2];
    const rows = entries(cv).filter(row => normalize(row.name) === normalize(label));
    const index = Number(match[1]) - 1;
    if (rows.length !== 1 || !Number.isSafeInteger(index) || index < 0 || index >= rows[0].entry.highlights.length) return { kind: "clarify" };
    const row = rows[0];
    const base = { kind: "list-item", section: row.section, entryId: row.entry.id, list: "highlights", index, expectedValue: row.entry.highlights[index] };
    if (moveBullet) {
      const toIndex = Number(moveBullet[2]) - 1;
      return toIndex >= 0 && toIndex < row.entry.highlights.length ? checked({ ...base, action: "move", toIndex }) : { kind: "clarify" };
    }
    return checked(replaceBullet ? { ...base, action: "replace", value: replaceBullet[3].trim() } : { ...base, action: "remove" });
  }
  const removeSkill = /^(?:remove|delete)\s+skill\s+(.+?)\s+from\s+(.+)$/i.exec(text);
  if (removeSkill) {
    const group = cv.skills.filter(item => normalize(item.category) === normalize(removeSkill[2]));
    if (group.length !== 1) return { kind: "clarify" };
    const indices = group[0].items.flatMap((item, index) => normalize(item) === normalize(removeSkill[1]) ? [index] : []);
    if (indices.length !== 1) return { kind: "clarify" };
    return checked({ kind: "list-item", section: "skills", entryId: group[0].id, list: "items", action: "remove",
      index: indices[0], expectedValue: group[0].items[indices[0]] });
  }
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
    const section = entryNames[label.toLowerCase() as keyof typeof entryNames];
    const match = namedEntry(cv, section, name);
    if (!match) return { kind: "clarify" };
    const property = key.toLowerCase().replace(/ (\w)/g, (_, c: string) => c.toUpperCase());
    const entry = match as unknown as Record<string, unknown>;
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
