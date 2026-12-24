"use client";

import { useState } from "react";
import { Occ4Review } from "@/components/occ4/Occ4Review";
import { LiveDraft } from "@/components/occ4/Occ4Versions";
import { useCVStore } from "@/lib/store/cvStore";
import { useStudioResults } from "@/lib/store/studioResultStore";
import { useContextMatches } from "@/lib/v4/studioContext";
import { applyStudioReview } from "@/lib/v4/studioReview";
import "@/components/occ4/occ4.css";

/**
 * The review Copilot ran on this CV. One line, so the CV stays in view while suggestions are applied from the
 * chat; it opens to the same card, with the same approval rules, for applying them here.
 */
export function V4ReviewResult() {
  const cv = useCVStore(s => s.cv);
  const review = useStudioResults(s => s.review);
  const setReview = useStudioResults(s => s.setReview);
  const [opened, setOpened] = useState<unknown>(null);
  if (!useContextMatches(review) || !review) return null;
  const { advice, skipped } = review.source;
  const open = opened === advice;
  const count = advice.recommendations.length;
  function apply(picks: number[]) {
    const next = applyStudioReview(useStudioResults.getState().review, picks);
    if (next) setReview(next);
    return !!next;
  }
  return (
    <section className="v4-review-result" aria-label="CV review from Copilot">
      <div className="v4-review-bar">
        <span><b>CV review from Copilot</b> · {count} {count === 1 ? "suggestion" : "suggestions"}</span>
        <button type="button" className="or-btn" aria-expanded={open} onClick={() => setOpened(open ? null : advice)}>{open ? "Hide" : "Show"}</button>
        <button type="button" className="or-btn" onClick={() => setReview(null)}>Dismiss</button>
      </div>
      {open && <LiveDraft.Provider value={cv}>
        <Occ4Review conversation={false} advice={advice} draft={review.source.before} exclusions={skipped}
          onToggle={(n, skip) => { if (skip) skipped?.add(n); else skipped?.delete(n); }} onApply={apply} />
      </LiveDraft.Provider>}
    </section>
  );
}
