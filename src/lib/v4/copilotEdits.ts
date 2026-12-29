import type { NextStep } from "./followUp";
import { applyReviewed, diffCv, type CvChange } from "@/lib/ai/cvDiff";
import { previewScopedEdit } from "./scopedRefine";
import { packCvEdits, type CvEdit } from "./structuredCvEdit";
import type { CVData } from "@/lib/cv/schema";
import { validateEvidenceRewrite } from "@/lib/occ/evidenceRewrite";
import type { OccAdvice, OccRecommendation } from "@/lib/occ/recommendations";
import { exactCvFieldForEvidence, patchCvField } from "@/lib/occ/versionPatch";

export type Proposals = { before: CVData; skipped?: Set<number>; /** What is left of the recommendation these came from. */ next?: NextStep } & (
  | { kind: "review"; advice: OccAdvice }
  | { kind: "refine"; after: CVData; changes: CvChange[]; edit?: CvEdit }
);
export type Selection = "all" | number[];
export type EditRequest = "undo" | "compare" | "save" | "invalid" | Selection;

const ordinals = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];

// Only a complete command can select changes. Never guess at a partial list.
export function editRequest(value: string): EditRequest | null {
  const text = value.toLowerCase().trim().replace(/^(?:please |can you |could you )/, "").replace(/[.?!]+$/, "");
  if (/^undo(?: (?:the |my )?(?:last )?(?:edit|change|changes|step))?$/.test(text)) return "undo";
  if (/^(?:compare(?: (?:my |the )?(?:versions|changes|cvs|draft|before and after))?|show (?:me )?(?:the )?(?:changes|differences|before and after))$/.test(text)) return "compare";
  if (/^save (?:as (?:a )?new version|(?:this |my )?(?:cv|draft) as (?:a )?new version)$/.test(text)) return "save";
  if (!/^(apply|accept|use|implement)\s/.test(text)) return null;
  const list = text.replace(/^\w+\s+/, "").replace(/ to (?:my |the )?(?:cv|draft)$/, "");
  if (!/^(?:(?:the |only )?(?:all|recommendations?|suggestions?|edits?|changes?|numbers?|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\b|(?:the |only )?#?\d)/.test(list)) return null;
  if (/^all(?: (?:the |suggested )?(?:recommendations|suggestions|edits|changes))?$/.test(list)) return "all";
  const cleaned = list.replace(/\b(?:the|only|recommendations?|suggestions?|edits?|changes?|numbers?|ones?)\b/g, " ").trim();
  const picks = cleaned.split(/\s*(?:,\s*(?:and\s+)?|\band\b|&)\s*/).map(part => {
    const n = /^#?(\d+)(?:st|nd|rd|th)?$/.exec(part.trim());
    return n ? Number(n[1]) : ordinals.indexOf(part.trim()) + 1;
  });
  return picks.every(n => Number.isSafeInteger(n) && n > 0) ? [...new Set(picks)] : "invalid";
}

export function reviewField(cv: CVData, item: OccRecommendation) {
  return item.assessment === "supported" && item.cvEvidence && validateEvidenceRewrite(item.cvEvidence, item.sampleWording)
    ? exactCvFieldForEvidence(cv, item.cvEvidence) : null;
}

/** Return exactly the selected structured operations for persistence, not the
 * original full batch. No partial or conflicting selection is accepted. */
export function selectedCvEdit(source: Proposals, selection: Selection): CvEdit | null {
  if (source.kind !== "refine" || !source.edit) return null;
  const count = source.changes.length;
  const picks = selection === "all" ? Array.from({ length: count }, (_, i) => i + 1).filter(n => !source.skipped?.has(n)) : selection;
  if (!picks.length || new Set(picks).size !== picks.length || picks.some(n => !Number.isInteger(n) || n < 1 || n > count || source.skipped?.has(n))) return null;
  if (source.edit.kind !== "batch") return picks.length === 1 && picks[0] === 1 ? source.edit : null;
  if (source.edit.edits.length !== count) return null;
  // Preserve planned order (important for independent appends).
  return packCvEdits(source.edit.edits.filter((_, i) => picks.includes(i + 1)));
}

// Multi-item approval is atomic, even if two recommendations target the same field.
export function selectedDraft(source: Proposals, selection: Selection): CVData | null {
  const { before } = source;
  const count = source.kind === "review" ? source.advice.recommendations.length : source.changes.length;
  const picks = selection === "all" ? Array.from({ length: count }, (_, i) => i + 1).filter(n => !source.skipped?.has(n)) : selection;
  if (!picks.length || picks.some(n => source.skipped?.has(n) || !Number.isInteger(n) || n < 1 || n > count)) return null;
  if (source.kind === "refine") {
    if (source.edit) { const edit = selectedCvEdit(source, selection); return edit ? previewScopedEdit(before, edit) : null; }
    const rejected = source.changes.filter((_, i) => !picks.includes(i + 1)).map(c => c.id);
    const next = applyReviewed(before, source.after, rejected);
    return diffCv(before, next).length === picks.length ? next : null;
  }
  let next = before;
  for (const n of picks) {
    const rec = source.advice.recommendations[n - 1];
    const target = reviewField(before, rec);
    if (!target || !rec.sampleWording) return null;
    const updated = patchCvField(next, target.field, target.text, rec.sampleWording);
    if (!updated) return null;
    next = updated;
  }
  return next;
}

// Saved CVs may have different employers and lengths. Compare complete sections
// without pairing unrelated jobs by position or showing internal record IDs.
export function sections(cv: CVData) {
  const b = cv.basics;
  const line = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(" · ");
  return [
    ["Contact", [line(b.fullName, b.email, b.phone, b.location), ...b.links.map(l => line(l.label, l.url))]],
    ["Headline", [b.title]],
    ["Summary", [b.summary]],
    ["Experience", cv.experience.flatMap(e => [line(e.role, e.company, e.location, e.startDate, e.endDate, e.current ? "Present" : ""), ...e.highlights])],
    ["Projects", cv.projects.flatMap(p => [line(p.name, p.role, p.url, p.startDate, p.endDate), ...p.highlights])],
    ["Education", cv.education.map(e => line(e.institution, e.degree, e.field, e.startDate, e.endDate, e.details))],
    ["Skills", cv.skills.map(s => line(s.category, s.items.join(", ")))],
    ["Certifications", cv.certifications.map(c => line(c.name, c.issuer, c.date, c.url))],
    ["Section order", cv.order ?? []],
  ] as const;
}

export function versionChanges(before: CVData, after: CVData) {
  const old = sections(before);
  return sections(after).flatMap(([label, lines], index) => {
    const oldText = old[index][1].join("\n");
    const newText = lines.join("\n");
    return oldText === newText ? [] : [{ label, oldText, newText }];
  });
}
