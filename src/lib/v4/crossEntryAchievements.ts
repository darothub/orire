import type { CVData } from "@/lib/cv/schema";

/** Advisory only: this module never edits or removes CV content. */
export type SimilarAchievement = {
  first: { section: "experience" | "projects"; entryId: string; label: string; index: number; text: string };
  second: { section: "experience" | "projects"; entryId: string; label: string; index: number; text: string };
  overlap: number;
};

const stopwords = new Set(["the", "and", "for", "with", "from", "that", "this", "into", "using", "through", "across", "were", "have", "has", "our", "their", "your", "built", "worked", "developed", "implemented", "improved", "delivered"]);
const tokens = (text: string) => new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(word => word.length > 2 && !stopwords.has(word)));
const numbers = (text: string) => (text.match(/\b\d+(?:[.,]\d+)?%?\b/g) ?? []).sort().join("|");

/**
 * Finds possible cross-entry repetition for user review, not semantic equivalence.
 * Different numbers are never merged into a candidate: they may represent
 * distinct outcomes. Entries within the same employer/project are excluded.
 */
export function findCrossEntryAchievementCandidates(cv: CVData, limit = 5): SimilarAchievement[] {
  const rows = [
    ...cv.experience.map(entry => ({ section: "experience" as const, entryId: entry.id, label: entry.company, highlights: entry.highlights })),
    ...cv.projects.map(entry => ({ section: "projects" as const, entryId: entry.id, label: entry.name, highlights: entry.highlights })),
  ].flatMap(entry => entry.highlights.map((text, index) => ({ section: entry.section, entryId: entry.entryId, label: entry.label, index, text })))
    .filter(row => row.text.trim().length >= 20);
  const candidates: SimilarAchievement[] = [];
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const first = rows[i], second = rows[j];
      if (first.entryId === second.entryId || numbers(first.text) !== numbers(second.text)) continue;
      const a = tokens(first.text), b = tokens(second.text);
      if (a.size < 3 || b.size < 3) continue;
      const shared = [...a].filter(word => b.has(word)).length;
      const overlap = shared / new Set([...a, ...b]).size;
      if (shared >= 3 && overlap >= 0.6) candidates.push({ first, second, overlap });
    }
  }
  return candidates.sort((a, b) => b.overlap - a.overlap || a.first.entryId.localeCompare(b.first.entryId)).slice(0, Math.max(0, Math.min(20, Math.floor(limit))));
}
