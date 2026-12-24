"use client";

import { Occ4Review } from "@/components/occ4/Occ4Review";
import { LiveDraft } from "@/components/occ4/Occ4Versions";
import { useCVStore } from "@/lib/store/cvStore";
import { useStudioResults } from "@/lib/store/studioResultStore";
import { useContextMatches } from "@/lib/v4/studioContext";
import { applyStudioReview } from "@/lib/v4/studioReview";
import "@/components/occ4/occ4.css";

/** The review Copilot ran on this CV, shown in Studio with the same card and the same approval rules. */
export function V4ReviewResult() {
  const cv = useCVStore(s => s.cv);
  const review = useStudioResults(s => s.review);
  const setReview = useStudioResults(s => s.setReview);
  if (!useContextMatches(review) || !review) return null;
  const skipped = review.source.skipped;
  function apply(picks: number[]) {
    const next = applyStudioReview(useStudioResults.getState().review, picks);
    if (next) setReview(next);
    return !!next;
  }
  return (
    <section className="v4-review-result" aria-label="CV review from Copilot">
      <div className="v4-dialog-head"><b>CV review from Copilot</b><button type="button" className="or-btn" onClick={() => setReview(null)}>Dismiss</button></div>
      <LiveDraft.Provider value={cv}>
        <Occ4Review conversation={false} advice={review.source.advice} draft={review.source.before} exclusions={skipped}
          onToggle={(n, skip) => { if (skip) skipped?.add(n); else skipped?.delete(n); }} onApply={apply} />
      </LiveDraft.Provider>
    </section>
  );
}
