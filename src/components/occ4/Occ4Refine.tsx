"use client";

import { useContext, useState } from "react";
import { LiveDraft } from "./Occ4Versions";
import type { CVData } from "@/lib/cv/schema";
import { scopedOperationApplied, scopedRewriteApplied } from "@/lib/v4/scopedEditPreview";
import type { CvEdit } from "@/lib/v4/structuredCvEdit";
import { diffCv, type CvChange } from "@/lib/ai/cvDiff";
import { CopilotCard } from "@/components/ui/CopilotCard";
import { Button } from "@/components/ui/Button";
import { ClaimFlags } from "@/components/ui/ClaimFlags";
import { Diff } from "@/components/ui/Diff";

const Spark = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="var(--or-violet)" strokeWidth="2" aria-hidden>
    <path d="M12 2l2.4 7.4H22l-6 4.5 2.3 7.1L12 16.5 5.7 21l2.3-7.1-6-4.5h7.6z" />
  </svg>
);

/** A whole section is a list, so it reads as one. */
const lines = (items: string[], list: boolean) => items.map(item => list ? `• ${item}` : item).join("\n");

/**
 * Refine review card — a full-CV, JD-tailored pass. Each proposed change can be
 * accepted or rejected; applying writes the accepted set into the working draft
 * (via onApply). Fact-grounded: changes only rephrase evidence already in the CV.
 */
export function Occ4Refine({ before, changes, onApply, exclusions, onToggle, targeted = true, voice = false, edit }: {
  before: CVData;
  edit?: CvEdit;
  targeted?: boolean;
  voice?: boolean;
  changes: CvChange[];
  exclusions?: Set<number>;
  onToggle: (n: number, skip: boolean) => void;
  onApply: (rejected: Set<string>) => boolean;
}) {
  const [rejected, setRejected] = useState(() => new Set(changes.filter((_, i) => exclusions?.has(i + 1)).map(c => c.id)));
  const current = useContext(LiveDraft);
  const edits = current ? diffCv(before, current) : [];
  const appliedIds = new Set(changes.filter((c, i) => edit && current ? edit.kind === "batch"
    ? !!edit.edits[i] && scopedOperationApplied(before, current, edit.edits[i]) : scopedRewriteApplied(current, edit) : edits.some(e =>
    e.id === c.id && JSON.stringify(e.after) === JSON.stringify(c.after))).map(c => c.id));
  const applied = appliedIds.size > 0;
  const [conflict, setConflict] = useState(false);
  const section = changes.some(c => c.why);
  const accepted = changes.filter((c) => !rejected.has(c.id)).length;

  function toggle(id: string) {
    const index = changes.findIndex(c => c.id === id) + 1;
    onToggle(index, !rejected.has(id));
    setRejected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <CopilotCard title={edit?.kind === "batch" ? "Scoped edits — review changes" : voice ? "Tone rewrite — suggested edits" : section ? "Section rewrite — review changes" : targeted ? "Refine — tailored to the JD" : "Refine — suggested edits"} icon={<Spark />} tag={`${changes.length} change${changes.length === 1 ? "" : "s"}`}>
      <p className="occ4-advice-summary">
        Review each change, drop any you don&rsquo;t want, then apply the
        rest to your working draft.
      </p>
      {changes.map((c, i) => (
        <div className={`occ4-rec${rejected.has(c.id) ? " occ4-rec--off" : ""}`} key={c.id}>
          <div className="occ4-rec-head">
            <span className="occ4-number">{i + 1}</span><b>{c.label}</b>
            <button
              type="button"
              className={`occ4-refine-toggle${rejected.has(c.id) ? " off" : ""}`}
              aria-pressed={!rejected.has(c.id)}
              disabled={applied || conflict}
              onClick={() => toggle(c.id)}
            >
              {applied ? (appliedIds.has(c.id) ? "Applied" : "Skipped") : rejected.has(c.id) ? "Skipped" : "Accepted"}
            </button>
          </div>
          {c.evidence && <p className="occ4-advice-summary">Your confirmed facts: {c.evidence}</p>}
          <ClaimFlags flags={c.flags} skipped={rejected.has(c.id)} />
          <Diff oldText={lines(c.before, !!c.why)} newText={lines(c.after, !!c.why)} grounded={!c.flags && (edit?.kind !== "batch" || !!c.evidence)} why={c.flags ? undefined : c.why ?? (c.evidence ? "Based on the facts you supplied. Verify the wording." : edit?.kind === "batch" ? "Review this individual change before applying." : "Fact-grounded — rephrases evidence already in your CV.")} />
        </div>
      ))}
      <div className="occ4-rec-apply">
        {applied ? (
          <span className="occ4-applied">✓ Applied to your draft</span>
        ) : (
          <Button variant="gold" size="sm" disabled={accepted === 0 || conflict} onClick={() => { if (!onApply(rejected)) setConflict(true); }}>
            Apply {accepted} change{accepted === 1 ? "" : "s"}
          </Button>
        )}
      </div>
      {conflict && <p role="alert">{voice ? "Your CV or job has changed. Preview the tone rewrite again before applying these changes." : "Your draft has changed. Run Refine again before applying these changes."}</p>}
      <p className="occ4-disclaimer">
        {edit?.kind === "batch" ? "Only selected edits will be applied. Verify every change." : section ? "Every bullet is word for word from your CV or your message. Check each claim before saving." : changes.some(c => c.evidence) ? "New achievements use your supplied facts, not the job description. Verify each claim before saving." : voice ? "Tone rewrite is intended to change wording only. Verify each claim before saving." : changes.some(c => c.flags) ? "Changes that need your check start as skipped. Accept one only if the claim is true." : <>Refine never invents employers, dates or metrics — it only restructures and rephrases what&rsquo;s
        already in your CV. Verify before saving.</>}
      </p>
    </CopilotCard>
  );
}
