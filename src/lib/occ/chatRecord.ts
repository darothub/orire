import { diffCv } from "@/lib/ai/cvDiff";
import type { CVData } from "@/lib/cv/schema";
import type { OccAdvice } from "@/lib/occ/recommendations";
import { versionChanges } from "@/lib/v4/copilotEdits";
import { scopedEditPreviews } from "@/lib/v4/scopedEditPreview";
import type { CvEdit } from "@/lib/v4/structuredCvEdit";

/**
 * What a saved chat keeps beside a message, so a reload still shows what was suggested
 * and what the user decided. It is history to read: it can never apply a change, and it
 * is never sent to a model. It holds the wording that changed, not a whole CV. Images are
 * redrawn from the user's own saved CV, so they disappear when that CV is deleted.
 */
export type RecordChange = { label: string; before: string; after: string; note?: string };
export type ChatRecord = {
  v: 1;
  kind: "suggested" | "compared" | "approved" | "declined" | "undone" | "redone" | "cv";
  title: string;
  status?: string;
  changes: RecordChange[];
  /** Changes left out to keep the record small. */
  more?: number;
  /** Suggestions the user left out when approving. */
  skipped?: string[];
  /** `savedAt` names the exact saved change, for its before and after images. */
  cv?: { id: string; savedAt?: string };
};

export const RECORD_MAX_BYTES = 12000;
const TEXT_MAX = 3000;
const LABEL_MAX = 300;
const CHANGES_MAX = 40;
const KINDS = ["suggested", "compared", "approved", "declined", "undone", "redone", "cv"] as const;

const SECTION_OF: Record<string, string | undefined> = { title: "Headline", summary: "Summary", experience: "Experience", project: "Projects", skills: "Skills" };

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).byteLength;
const clip = (value: string, max: number) => value.length > max ? value.slice(0, max - 1) + "…" : value;

export function recordChanges(before: CVData, after: CVData, edit?: CvEdit): RecordChange[] {
  const scoped = edit && scopedEditPreviews(before, after, edit);
  if (scoped) return scoped.map(c => ({ label: c.label, before: c.oldText, after: c.newText }));
  const sections = versionChanges(before, after);
  const items = diffCv(before, after);
  // Item-level wording reads better, but only when it covers every changed section.
  const covered = new Set(items.map(c => SECTION_OF[c.kind]));
  return sections.every(s => covered.has(s.label))
    ? items.map(c => ({ label: c.label, before: c.before.join("\n"), after: c.after.join("\n") }))
    : sections.map(c => ({ label: c.label, before: c.oldText, after: c.newText }));
}

export const adviceChanges = (advice: OccAdvice): RecordChange[] => advice.recommendations.map(r => ({
  label: r.requirement, before: r.sampleWording ? r.cvEvidence ?? "" : "", after: r.sampleWording ?? "", note: r.suggestion,
}));

/** Always returns a record that fits: whole changes are left out and counted, never silently. */
export function chatRecord(input: Omit<ChatRecord, "v" | "more">): ChatRecord {
  const changes = input.changes.map(c => ({ label: clip(c.label, LABEL_MAX), before: clip(c.before, TEXT_MAX), after: clip(c.after, TEXT_MAX),
    ...(c.note ? { note: clip(c.note, LABEL_MAX) } : {}) }));
  const base: ChatRecord = { v: 1, kind: input.kind, title: clip(input.title, LABEL_MAX), changes: [],
    ...(input.status ? { status: clip(input.status, 1000) } : {}),
    ...(input.skipped?.length ? { skipped: input.skipped.slice(0, CHANGES_MAX).map(s => clip(s, 100)) } : {}),
    ...(input.cv ? { cv: input.cv } : {}) };
  let keep = Math.min(changes.length, CHANGES_MAX);
  for (;;) {
    const more = changes.length - keep;
    const record = { ...base, changes: changes.slice(0, keep), ...(more ? { more } : {}) };
    if (!keep || bytes(record) <= RECORD_MAX_BYTES) return record;
    keep--;
  }
}

const text = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max;
const only = (v: object, keys: string[]) => Object.keys(v).every(k => keys.includes(k));
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Exact, bounded fields only. Used on the way in and again on the way out. */
export function parseChatRecord(value: unknown): ChatRecord | null {
  if (!object(value) || !only(value, ["v", "kind", "title", "status", "changes", "more", "skipped", "cv"]) || value.v !== 1) return null;
  const { kind, title, status, changes, more, skipped, cv } = value;
  if (!KINDS.includes(kind as typeof KINDS[number]) || !text(title, LABEL_MAX) || !title.trim()) return null;
  if (status !== undefined && !text(status, 1000)) return null;
  if (!Array.isArray(changes) || changes.length > CHANGES_MAX || !changes.every(c => object(c) && only(c, ["label", "before", "after", "note"]) &&
    text(c.label, LABEL_MAX) && text(c.before, TEXT_MAX) && text(c.after, TEXT_MAX) && (c.note === undefined || text(c.note, LABEL_MAX)))) return null;
  if (more !== undefined && (!Number.isSafeInteger(more) || (more as number) < 1 || (more as number) > 1000)) return null;
  if (skipped !== undefined && (!Array.isArray(skipped) || skipped.length > CHANGES_MAX || !skipped.every(s => text(s, 100)))) return null;
  if (cv !== undefined && (!object(cv) || !only(cv, ["id", "savedAt"]) || !text(cv.id, 100) || !/^c[a-z0-9]+$/i.test(cv.id) ||
    cv.savedAt !== undefined && (!text(cv.savedAt, 40) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(cv.savedAt)))) return null;
  return bytes(value) <= RECORD_MAX_BYTES ? value as unknown as ChatRecord : null;
}
