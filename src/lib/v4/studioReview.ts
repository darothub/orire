import { useCVStore } from "@/lib/store/cvStore";
import type { CvReview } from "@/lib/store/studioResultStore";
import { selectedDraft } from "./copilotEdits";
import { contextMatches } from "./studioContext";

/** Apply chosen review suggestions to the Studio CV. Null when the CV or job moved on, or a pick is not safe. */
export function applyStudioReview(review: CvReview | null, picks: number[]): CvReview | null {
  if (!review || !contextMatches(review)) return null;
  const next = selectedDraft({ ...review.source, before: review.before }, picks);
  if (!next) return null;
  useCVStore.getState().applyRefinedCV(next);
  return { ...review, before: next };
}
