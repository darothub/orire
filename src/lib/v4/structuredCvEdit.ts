import type { CVData } from "@/lib/cv/schema";
import { sameCvContent, type CvContent } from "./cvResource";

/**
 * A narrow, deterministic CV mutation contract. The model may suggest an edit,
 * but only this allowlisted operation can change the stored document.
 *
 * String-array bullets and skills have no persistent IDs in the current schema:
 * expectedValue is therefore mandatory for positional edits. A concurrent
 * reorder or rewrite is rejected instead of silently editing another item.
 */
export type CvEdit =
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

export function isCvEdit(v: unknown): v is CvEdit {
  if (!record(v) || typeof v.section !== "string" || !fieldAllowlist[v.section]) return false;
  if (v.kind === "set-field") {
    return typeof v.field === "string" && fieldAllowlist[v.section].includes(v.field) &&
      (v.section === "basics" ? v.entryId === undefined : validId(v.entryId)) &&
      validText(v.expectedValue) && validText(v.value) &&
      Object.keys(v).every(k => ["kind", "section", "entryId", "field", "expectedValue", "value"].includes(k));
  }
  if (v.kind === "list-item") {
    if (!["experience", "projects", "skills"].includes(v.section) || !validId(v.entryId) ||
      v.list !== (v.section === "skills" ? "items" : "highlights") ||
      !["append", "replace", "remove"].includes(String(v.action))) return false;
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
  const data: CVData = structuredClone(current.data);
  if (edit.kind === "set-field" && edit.section === "basics") {
    if (data.basics[edit.field] !== edit.expectedValue) return { ok: false, reason: "conflict" };
    data.basics[edit.field] = edit.value;
  } else {
    if (edit.section === "basics") return { ok: false, reason: "invalid" };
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
      if (edit.action === "append") values.push(edit.value);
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
