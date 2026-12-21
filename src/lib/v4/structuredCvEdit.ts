import type { CVData, Link } from "@/lib/cv/schema";
import { sameCvContent, type CvContent } from "./cvResource";

/**
 * A narrow, deterministic CV mutation contract. The model may suggest an edit,
 * but only this allowlisted operation can change the stored document.
 *
 * String-array bullets and skills have no persistent IDs in the current schema:
 * expectedValue is therefore mandatory for positional edits. A concurrent
 * reorder or rewrite is rejected instead of silently editing another item.
 */
export type CvEntrySection = "experience" | "education" | "projects" | "skills" | "certifications" | "links";
type EntryMap = { [K in Exclude<CvEntrySection, "links">]: CVData[K][number] } & { links: Link };
type Entry = EntryMap[CvEntrySection];
type CreateEntry = { [K in CvEntrySection]: { kind: "create-entry"; section: K; entry: EntryMap[K] } }[CvEntrySection];
type DeduplicateList =
  | { kind: "deduplicate-list"; section: "experience" | "projects"; entryId: string; list: "highlights"; expectedValues: string[] }
  | { kind: "deduplicate-list"; section: "skills"; entryId: string; list: "items"; expectedValues: string[] };

export type AtomicCvEdit =
  | CreateEntry
  | DeduplicateList
  | { kind: "merge-skill-groups"; sourceId: string; targetId: string; expectedSource: CVData["skills"][number]; expectedTarget: CVData["skills"][number] }
  | { kind: "set-link"; entryId: string; field: "label" | "url"; expectedValue: string; value: string }
  | { kind: "list-item"; section: "experience" | "projects" | "skills"; entryId: string; list: "highlights" | "items"; action: "move"; index: number; toIndex: number; expectedValue: string }
  | { kind: "remove-entry"; section: CvEntrySection; entryId: string; expectedEntry: Record<string, unknown> }
  | { kind: "set-field"; section: "basics"; field: "summary" | "title" | "fullName" | "email" | "phone" | "location"; expectedValue: string; value: string }
  | { kind: "set-field"; section: "experience"; entryId: string; field: "company" | "role" | "location" | "startDate" | "endDate"; expectedValue: string; value: string }
  | { kind: "set-field"; section: "education"; entryId: string; field: "institution" | "degree" | "field" | "startDate" | "endDate" | "details"; expectedValue: string; value: string }
  | { kind: "set-field"; section: "projects"; entryId: string; field: "name" | "role" | "url" | "startDate" | "endDate"; expectedValue: string; value: string }
  | { kind: "set-field"; section: "skills"; entryId: string; field: "category"; expectedValue: string; value: string }
  | { kind: "set-field"; section: "certifications"; entryId: string; field: "name" | "issuer" | "date" | "url"; expectedValue: string; value: string }
  | { kind: "list-item"; section: "experience" | "projects"; entryId: string; list: "highlights"; action: "replace" | "remove"; index: number; expectedValue: string; value?: string }
  | { kind: "list-item"; section: "skills"; entryId: string; list: "items"; action: "replace" | "remove"; index: number; expectedValue: string; value?: string }
  | { kind: "list-item"; section: "experience" | "projects"; entryId: string; list: "highlights"; action: "append"; value: string }
  | { kind: "list-item"; section: "skills"; entryId: string; list: "items"; action: "append"; value: string };

/** A bounded atomic set. Each selected operation must be independent of all
 * others; disjoint fields/items can be reviewed and skipped individually. */
export type CvEdit = AtomicCvEdit | { kind: "batch"; edits: AtomicCvEdit[] };
export const MAX_CV_EDIT_BATCH = 5;
type Footprint = { section: string; id: string; field: string; slot?: string };
function footprints(edit: AtomicCvEdit): Footprint[] {
  if (edit.kind === "merge-skill-groups") return [edit.sourceId, edit.targetId].map(id => ({ section: "skills", id, field: "*" }));
  if (edit.kind === "create-entry") return [{ section: edit.section, id: edit.entry.id, field: "*" }];
  if (edit.kind === "set-link") return [{ section: "links", id: edit.entryId, field: edit.field }];
  if (edit.kind === "set-field" && edit.section === "basics") return [{ section: "basics", id: "", field: edit.field }];
  const base = { section: edit.section, id: edit.entryId };
  if (edit.kind === "remove-entry") return [{ ...base, field: "*" }];
  if (edit.kind === "set-field") return [{ ...base, field: edit.field }];
  if (edit.kind === "list-item" && edit.action === "replace") return [{ ...base, field: edit.list, slot: "index:" + edit.index }];
  if (edit.kind === "list-item" && edit.action === "append") return [{ ...base, field: edit.list, slot: "append:" + edit.value.trim().toLowerCase().replace(/\s+/g, " ") }];
  // Reorders, removals and list-wide changes invalidate positional siblings.
  return [{ ...base, field: edit.list }];
}
export function independentCvEdits(edits: readonly AtomicCvEdit[]): boolean {
  const seen: Footprint[] = [];
  for (const edit of edits) for (const next of footprints(edit)) {
    if (seen.some(old => old.section === next.section && old.id === next.id &&
      (old.field === "*" || next.field === "*" || old.field === next.field && (!old.slot || !next.slot || old.slot === next.slot)))) return false;
    seen.push(next);
  }
  return true;
}
export function isCvEdit(v: unknown): v is CvEdit {
  if (record(v) && v.kind === "batch") return Object.keys(v).every(k => k === "kind" || k === "edits") &&
    Array.isArray(v.edits) && v.edits.length >= 2 && v.edits.length <= MAX_CV_EDIT_BATCH &&
    v.edits.every(isAtomicCvEdit) && independentCvEdits(v.edits);
  return isAtomicCvEdit(v);
}
export function packCvEdits(edits: AtomicCvEdit[]): CvEdit | null {
  if (!edits.length || edits.length > MAX_CV_EDIT_BATCH || !edits.every(isAtomicCvEdit) || !independentCvEdits(edits)) return null;
  return edits.length === 1 ? edits[0] : { kind: "batch", edits };
}

export type CvEditResult =
  | { ok: true; content: CvContent }
  | { ok: false; reason: "invalid" | "not-found" | "conflict" | "no-change" };

const fieldAllowlist: Record<string, readonly string[]> = {
  basics: ["summary", "title", "fullName", "email", "phone", "location"],
  experience: ["company", "role", "location", "startDate", "endDate"],
  education: ["institution", "degree", "field", "startDate", "endDate", "details"],
  projects: ["name", "role", "url", "startDate", "endDate"],
  skills: ["category"],
  certifications: ["name", "issuer", "date", "url"],
};
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const validText = (v: unknown): v is string => typeof v === "string" && v.length <= 30000;
const validId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 30000;

const entryShape = {
  experience: { required: ["company", "role"], optional: ["location", "startDate", "endDate"], lists: ["highlights"], bools: ["current"] },
  education: { required: ["institution", "degree"], optional: ["field", "startDate", "endDate", "details"], lists: [], bools: [] },
  projects: { required: ["name"], optional: ["role", "url", "startDate", "endDate"], lists: ["highlights"], bools: [] },
  skills: { required: ["category"], optional: [], lists: ["items"], bools: [] },
  certifications: { required: ["name"], optional: ["issuer", "date", "url"], lists: [], bools: [] },
  links: { required: ["label", "url"], optional: [], lists: [], bools: [] },
};
const entrySection = (value: unknown): value is CvEntrySection => typeof value === "string" && Object.hasOwn(entryShape, value);
const validList = (value: unknown): value is string[] => Array.isArray(value) && value.length <= 500 && value.every(validText);
function validEntry(section: CvEntrySection, value: unknown): boolean {
  if (!record(value) || !validId(value.id)) return false;
  const { required, optional, lists, bools } = entryShape[section];
  if (section === "links" && (typeof value.url !== "string" || !/^https?:\/\/[^\s]+$/i.test(value.url))) return false;
  return required.every(key => { const val = value[key]; return validText(val) && !!val.trim(); }) &&
    optional.every(key => value[key] === undefined || validText(value[key])) &&
    lists.every(key => validList(value[key])) &&
    bools.every(key => value[key] === undefined || typeof value[key] === "boolean") &&
    Object.keys(value).every(key => ["id", ...required, ...optional, ...lists, ...bools].includes(key));
}
function entriesFor(data: CVData, section: CvEntrySection): Entry[] {
  return section === "links" ? data.basics.links : data[section];
}
const canonicalEntry = (value: object, omitId = false) => JSON.stringify(Object.entries(value)
  .filter(([key, val]) => val !== undefined && (!omitId || key !== "id")).sort(([a], [b]) => a.localeCompare(b)));
const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((value, i) => value === b[i]);

export function isAtomicCvEdit(v: unknown): v is AtomicCvEdit {
  if (!record(v)) return false;
  if (v.kind === "set-link") {
    return validId(v.entryId) && (v.field === "label" || v.field === "url") &&
      validText(v.expectedValue) && validText(v.value) &&
      Object.keys(v).every(k => ["kind", "entryId", "field", "expectedValue", "value"].includes(k));
  }
  if (v.kind === "merge-skill-groups") {
    return validId(v.sourceId) && validId(v.targetId) && v.sourceId !== v.targetId &&
      validEntry("skills", v.expectedSource) && validEntry("skills", v.expectedTarget) &&
      record(v.expectedSource) && record(v.expectedTarget) && v.expectedSource.id === v.sourceId && v.expectedTarget.id === v.targetId &&
      Object.keys(v).every(key => ["kind", "sourceId", "targetId", "expectedSource", "expectedTarget"].includes(key));
  }
  if (v.kind === "create-entry") return entrySection(v.section) && validEntry(v.section, v.entry) &&
    Object.keys(v).every(key => ["kind", "section", "entry"].includes(key));
  if (v.kind === "remove-entry") {
    return entrySection(v.section) &&
      validId(v.entryId) && record(v.expectedEntry) && v.expectedEntry.id === v.entryId &&
      Object.keys(v).every(k => ["kind", "section", "entryId", "expectedEntry"].includes(k));
  }
  if (typeof v.section !== "string" || !Object.hasOwn(fieldAllowlist, v.section)) return false;
  if (v.kind === "deduplicate-list") return ["experience", "projects", "skills"].includes(v.section) && validId(v.entryId) &&
    v.list === (v.section === "skills" ? "items" : "highlights") && validList(v.expectedValues) &&
    Object.keys(v).every(key => ["kind", "section", "entryId", "list", "expectedValues"].includes(key));
  if (v.kind === "set-field") {
    return typeof v.field === "string" && fieldAllowlist[v.section].includes(v.field) &&
      (v.section === "basics" ? v.entryId === undefined : validId(v.entryId)) &&
      validText(v.expectedValue) && validText(v.value) &&
      Object.keys(v).every(k => ["kind", "section", "entryId", "field", "expectedValue", "value"].includes(k));
  }
  if (v.kind === "list-item") {
    if (!["experience", "projects", "skills"].includes(v.section) || !validId(v.entryId) ||
      v.list !== (v.section === "skills" ? "items" : "highlights") ||
      (typeof v.action !== "string" || !["append", "replace", "remove", "move"].includes(v.action))) return false;
    if (v.action === "move") return Number.isSafeInteger(v.index) && Number(v.index) >= 0 &&
      Number.isSafeInteger(v.toIndex) && Number(v.toIndex) >= 0 && validText(v.expectedValue) &&
      v.value === undefined &&
      Object.keys(v).every(k => ["kind", "section", "entryId", "list", "action", "index", "toIndex", "expectedValue"].includes(k));
    if (v.action === "append") return validText(v.value) && v.value.trim().length > 0 &&
      v.index === undefined && v.expectedValue === undefined &&
      Object.keys(v).every(k => ["kind", "section", "entryId", "list", "action", "value"].includes(k));
    return Number.isSafeInteger(v.index) && Number(v.index) >= 0 && validText(v.expectedValue) &&
      (v.action === "replace" ? validText(v.value) && v.value.trim().length > 0 : v.value === undefined) &&
      Object.keys(v).every(k => ["kind", "section", "entryId", "list", "action", "index", "expectedValue", "value"].includes(k));
  }
  return false;
}

/** Pure preview; persistence must additionally check document ownership and expected updatedAt in a transaction. */
export function applyCvEdit(current: CvContent, edit: unknown): CvEditResult {
  if (!isCvEdit(edit)) return { ok: false, reason: "invalid" };
  if (edit.kind === "batch") {
    let next = current;
    for (const operation of edit.edits) {
      const result = applyCvEdit(next, operation);
      if (!result.ok) return result;
      next = result.content;
    }
    return sameCvContent(next, current) ? { ok: false, reason: "no-change" } : { ok: true, content: next };
  }
  const data: CVData = structuredClone(current.data);
  if (edit.kind === "set-link") {
    const matches = data.basics.links.filter(link => link.id === edit.entryId);
    if (matches.length !== 1) return { ok: false, reason: matches.length ? "conflict" : "not-found" };
    const link = matches[0];
    if (link[edit.field] !== edit.expectedValue) return { ok: false, reason: "conflict" };
    link[edit.field] = edit.value;
  } else if (edit.kind === "create-entry") {
    const entries = entriesFor(data, edit.section);
    const all = (Object.keys(entryShape) as CvEntrySection[]).flatMap(section => entriesFor(data, section));
    if (entries.length >= 500 || all.some(entry => entry.id === edit.entry.id) ||
        entries.some(entry => canonicalEntry(entry, true) === canonicalEntry(edit.entry, true))) return { ok: false, reason: "conflict" };
    entries.push(structuredClone(edit.entry));
  } else if (edit.kind === "merge-skill-groups") {
    const sources = data.skills.filter(group => group.id === edit.sourceId);
    const targets = data.skills.filter(group => group.id === edit.targetId);
    if (!sources.length || !targets.length) return { ok: false, reason: "not-found" };
    if (sources.length !== 1 || targets.length !== 1 ||
        canonicalEntry(sources[0]) !== canonicalEntry(edit.expectedSource) ||
        canonicalEntry(targets[0]) !== canonicalEntry(edit.expectedTarget)) return { ok: false, reason: "conflict" };
    const merged = [...new Set([...targets[0].items, ...sources[0].items])];
    if (merged.length > 500) return { ok: false, reason: "invalid" };
    targets[0].items = merged;
    data.skills.splice(data.skills.indexOf(sources[0]), 1);
  } else if (edit.kind === "remove-entry") {
    const entries = entriesFor(data, edit.section);
    const index = entries.findIndex(entry => entry.id === edit.entryId);
    if (index < 0) return { ok: false, reason: "not-found" };
    if (entries.filter(entry => entry.id === edit.entryId).length !== 1 ||
        canonicalEntry(entries[index]) !== canonicalEntry(edit.expectedEntry))
      return { ok: false, reason: "conflict" };
    entries.splice(index, 1);
  } else if (edit.kind === "set-field" && edit.section === "basics") {
    if (data.basics[edit.field] !== edit.expectedValue) return { ok: false, reason: "conflict" };
    data.basics[edit.field] = edit.value;
  } else {
    const entries = data[edit.section];
    const matches = entries.filter(entry => entry.id === edit.entryId);
    if (matches.length !== 1) return { ok: false, reason: matches.length ? "conflict" : "not-found" };
    const entry = matches[0] as unknown as Record<string, unknown>;
    if (edit.kind === "set-field") {
      const existing = entry[edit.field];
      if ((existing ?? "") !== edit.expectedValue) return { ok: false, reason: "conflict" };
      entry[edit.field] = edit.value;
    } else {
      const list = entry[edit.list];
      if (!Array.isArray(list)) return { ok: false, reason: "invalid" };
      const values = list as string[];
      if (edit.kind === "deduplicate-list") {
        if (!sameList(values, edit.expectedValues)) return { ok: false, reason: "conflict" };
        entry[edit.list] = [...new Set(values)];
      } else if (edit.action === "append") {
        if (values.length >= 500) return { ok: false, reason: "invalid" };
        values.push(edit.value);
      }
      else if (edit.action === "move") {
        if (edit.index >= values.length || edit.toIndex >= values.length ||
            values[edit.index] !== edit.expectedValue) return { ok: false, reason: "conflict" };
        const [item] = values.splice(edit.index, 1);
        values.splice(edit.toIndex, 0, item);
      }
      else {
        if (edit.index >= values.length || values[edit.index] !== edit.expectedValue) return { ok: false, reason: "conflict" };
        if (edit.action === "replace") values[edit.index] = edit.value!;
        else values.splice(edit.index, 1);
      }
    }
  }
  const content = { ...current, data };
  return sameCvContent(content, current) ? { ok: false, reason: "no-change" } : { ok: true, content };
}
