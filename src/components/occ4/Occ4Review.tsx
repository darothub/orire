"use client";

import { useContext, useState } from "react";
import type { CVData } from "@/lib/cv/schema";
import type { OccAdvice } from "@/lib/occ/recommendations";
import { readCvField } from "@/lib/occ/versionPatch";
import { reviewField } from "@/lib/v4/copilotEdits";
import { LiveDraft } from "./Occ4Versions";
import { CopilotCard } from "@/components/ui/CopilotCard";
import { Button } from "@/components/ui/Button";
import { Diff } from "@/components/ui/Diff";

const Spark = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="var(--or-violet)" strokeWidth="2" aria-hidden>
    <path d="M12 2l2.4 7.4H22l-6 4.5 2.3 7.1L12 16.5 5.7 21l2.3-7.1-6-4.5h7.6z" />
  </svg>
);

const ASSESSMENT: Record<OccAdvice["recommendations"][number]["assessment"], { label: string; cls: string }> = {
  supported: { label: "Supported", cls: "occ4-badge--supported" },
  "needs-clarification": { label: "Needs clarification", cls: "occ4-badge--needs" },
  "not-found": { label: "Not found", cls: "occ4-badge--missing" },
};

/**
 * The CV review card, with Apply. Each supported rewrite that maps to a field
 * in the working draft gets an "Apply to my CV" button; applying writes the
 * approved wording into the draft (via onApply) and the preview + coverage move.
 * No draft (text-only paste) → suggestions render without Apply.
 */
export function Occ4Review({ advice, draft, onApply, exclusions, onToggle, conversation = true }: {
  advice: OccAdvice;
  conversation?: boolean;
  draft: CVData | null;
  exclusions?: Set<number>;
  onToggle: (n: number, skip: boolean) => void;
  onApply: (indices: number[]) => boolean;
}) {
  const current = useContext(LiveDraft);
  const [conflicts, setConflicts] = useState<Set<number>>(new Set());
  const [skipped, setSkipped] = useState(() => new Set(Array.from(exclusions ?? [], n => n - 1)));
  const fields = advice.recommendations.map(r => draft && reviewField(draft, r));
  const applied = (i: number) => {
    const target = fields[i];
    return current && target && readCvField(current, target.field) === advice.recommendations[i].sampleWording?.trim();
  };
  const appliable = fields.map((_, i) => i).filter(i => fields[i] && !applied(i) && !conflicts.has(i) && !skipped.has(i));
  function apply(indices: number[]) {
    if (!onApply(indices.map(i => i + 1))) setConflicts(prev => new Set([...prev, ...indices]));
  }
  function toggle(i: number) {
    const next = new Set(skipped);
    if (next.has(i)) next.delete(i);
    else next.add(i);
    onToggle(i + 1, next.has(i));
    setSkipped(next);
  }

  return (
    <CopilotCard title="CV review" icon={<Spark />}>
      <p className="occ4-advice-summary">{advice.summary}</p>
      {conversation && appliable.length > 0 && <p className="occ4-disclaimer">You can also ask to apply edits by number.</p>}
      <div className="occ4-recs">
        {advice.recommendations.map((r, i) => (
          <div className="occ4-rec" key={i}>
            <div className="occ4-rec-head">
              <span className="occ4-number">{i + 1}</span><b>{r.requirement}</b>
              <span className={`occ4-badge ${ASSESSMENT[r.assessment].cls}`}>{ASSESSMENT[r.assessment].label}</span>
            </div>
            <p className="occ4-rec-sug">{r.suggestion}</p>
            {r.cvEvidence && r.sampleWording && (
              <Diff
                oldText={r.cvEvidence}
                newText={r.sampleWording}
                why="Evidence-only rewrite — verify before applying it to your CV."
              />
            )}
            {r.cvEvidence && r.sampleWording && fields[i] && (
              <div className="occ4-rec-apply">
                {applied(i) ? (
                  <span className="occ4-applied">✓ Applied to your draft</span>
                ) : conflicts.has(i) ? (
                  <span role="alert">Your draft has changed. Run a new review before applying this suggestion.</span>
                ) : (
                  <>
                    {!skipped.has(i) && <Button variant="gold" size="sm" onClick={() => apply([i])}>Apply to my CV</Button>}
                    <Button variant="ghost" size="sm" onClick={() => toggle(i)}>{skipped.has(i) ? "Restore" : "Skip"}</Button>
                  </>
                )}
              </div>
            )}
            {r.question && <p className="occ4-rec-q">Q · {r.question}</p>}
          </div>
        ))}
      </div>
      {appliable.length > 1 && (
        <div className="occ4-rec-apply">
          <Button variant="primary" size="sm" onClick={() => apply(appliable)}>Apply all suggested ({appliable.length})</Button>
        </div>
      )}
      {advice.nextSteps.length > 0 && (
        <div className="occ4-next">
          <b>Next steps</b>
          <ul>{advice.nextSteps.map((s, i) => <li key={i}>{s}</li>)}</ul>
        </div>
      )}
      <p className="occ4-disclaimer">{advice.disclaimer}</p>
      {!draft && (
        <p className="occ4-disclaimer">Import a CV (PDF or DOCX) to apply these rewrites straight into an editable draft.</p>
      )}
    </CopilotCard>
  );
}
