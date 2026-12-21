import { ALL_SECTIONS, type CVData } from "@/lib/cv/schema";
import { getTemplateInfo } from "@/lib/templates/catalog";

/** The canonical Document identity and optimistic revision, shared by both surfaces. */
export type CvResourceRef = { id: string; updatedAt: string };
export type CvResource = CvResourceRef & {
  title: string; company: string | null; template: string; data: CVData; baseline: CVData | null; shared: boolean;
};
export type CvContent = { data: CVData; template: string };
export type RestoreDirection = "undo" | "redo";
export const isRestoreDirection = (value: unknown): value is RestoreDirection => value === "undo" || value === "redo";
export type RevisionPreview = {
  direction: RestoreDirection; expected: CvResourceRef; targetRevisionId: string;
  source: string; createdAt: string; before: CvContent; after: CvContent;
};
export type RevisionPreviewResult = { ok: true; preview: RevisionPreview } |
  { ok: false; reason: "conflict" | "not-found" | "no-history" };
export type RevisionMetadata = {
  id: string; documentId: string; source: string; operation: string; targetRevisionId: string | null;
  changedSections: string[]; createdAt: string; fromUpdatedAt: string; toUpdatedAt: string;
};
export type RevisionDetail = RevisionMetadata & { before: CvContent; after: CvContent };
export type RevisionPage = { revisions: RevisionMetadata[]; nextCursor: string | null };
export type CvResourceResult = { ok: true; resource: CvResource } | { ok: false; reason: "conflict" | "not-found" };

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const str = (v: unknown): v is string => typeof v === "string" && v.length <= 30000;
const strings = (v: unknown): boolean => Array.isArray(v) && v.length <= 500 && v.every(str);
const items = (v: unknown, required: string[], optional: string[], lists: string[] = [], bools: string[] = []): boolean =>
  Array.isArray(v) && v.length <= 500 && v.every(x => record(x) && str(x.id) && x.id.length > 0 &&
    required.every(k => str(x[k])) && optional.every(k => x[k] === undefined || str(x[k])) &&
    lists.every(k => strings(x[k])) && bools.every(k => x[k] === undefined || typeof x[k] === "boolean") &&
    Object.keys(x).every(k => ["id", ...required, ...optional, ...lists, ...bools].includes(k)));

export function isResourceRef(v: unknown): v is CvResourceRef {
  return record(v) && typeof v.id === "string" && v.id.length > 0 && v.id.length <= 100 &&
    typeof v.updatedAt === "string" && v.updatedAt.length <= 40 && Number.isFinite(Date.parse(v.updatedAt));
}

export function isCvContent(v: unknown): v is CvContent {
  if (!record(v) || typeof v.template !== "string" || !getTemplateInfo(v.template) || !record(v.data)) return false;
  const d = v.data;
  if (JSON.stringify(d).length > 200000 || !record(d.basics)) return false;
  const basics = ["fullName", "title", "email", "phone", "location", "summary"];
  return basics.every(k => str((d.basics as Record<string, unknown>)[k])) &&
    Object.keys(d.basics).every(k => [...basics, "links"].includes(k)) &&
    items(d.basics.links, ["label", "url"], []) &&
    items(d.experience, ["company", "role"], ["location", "startDate", "endDate"], ["highlights"], ["current"]) &&
    items(d.education, ["institution", "degree"], ["field", "startDate", "endDate", "details"]) &&
    items(d.skills, ["category"], [], ["items"]) &&
    items(d.projects, ["name"], ["role", "url", "startDate", "endDate"], ["highlights"]) &&
    items(d.certifications, ["name"], ["issuer", "date", "url"]) &&
    Array.isArray(d.order) && d.order.length <= ALL_SECTIONS.length &&
    d.order.every(k => ALL_SECTIONS.includes(k)) && new Set(d.order).size === d.order.length &&
    Object.keys(d).every(k => ["basics", "experience", "education", "skills", "projects", "certifications", "order"].includes(k));
}

/** JSONB may reorder object keys; array order remains meaningful. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (record(value)) return Object.fromEntries(Object.keys(value).sort().filter(k => value[k] !== undefined).map(k => [k, canonical(value[k])]));
  return value;
}
export function sameCvContent(a: CvContent, b: CvContent): boolean {
  return a.template === b.template && JSON.stringify(canonical(a.data)) === JSON.stringify(canonical(b.data));
}
export function sameResourceRef(a: CvResourceRef | null | undefined, b: CvResourceRef | null | undefined): boolean {
  return a === null && b === null || !!a && !!b && a.id === b.id && a.updatedAt === b.updatedAt;
}
