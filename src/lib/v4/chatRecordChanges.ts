import { diffCv } from "@/lib/ai/cvDiff";
import type { CVData } from "@/lib/cv/schema";
import type { RecordChange } from "@/lib/occ/chatRecord";
import type { OccAdvice } from "@/lib/occ/recommendations";
import { versionChanges } from "./copilotEdits";
import { scopedEditPreviews } from "./scopedEditPreview";
import type { CvEdit } from "./structuredCvEdit";

const SECTION_OF: Record<string, string | undefined> = { title: "Headline", summary: "Summary", experience: "Experience", project: "Projects", skills: "Skills" };

/** The wording that differs between two CVs, ready for a saved chat record. */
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
