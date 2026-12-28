"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Pill } from "@/components/ui/Pill";
import { useCVStore } from "@/lib/store/cvStore";
import { useTargetStore, isIdealStale } from "@/lib/store/targetStore";
import { useUsageStore } from "@/lib/store/usageStore";
import { remainingNote } from "@/lib/plan/plan";
import { INSTRUCTION_MAX } from "@/lib/ai/taskGuidance";
import { useStudioRefine } from "@/lib/v4/useStudioRefine";
import { useHydrated } from "@/lib/v4/useHydrated";
import { V4_COPILOT_HREF, V4_SIMULATE_EDIT_HREF } from "@/lib/v4/nav";
import { V4ChangeList } from "./V4ChangeList";
import { V4Paper } from "./V4Paper";
import { V4Progress } from "./V4Progress";
import { V4CurrentCvPreview } from "./V4CurrentCvPreview";
import { V4JobContext, V4ToolHero } from "./V4ToolHero";

/** Refine: rewrite the whole CV for one job description, then accept or skip each change. */
export function V4Refine() {
  const hydrated = useHydrated();
  const started = useCVStore((s) => s.started);
  const templateId = useCVStore((s) => s.activeTemplate);
  const label = useTargetStore((s) => isIdealStale(s) ? "" : s.label);
  const usage = useUsageStore((s) => s.summary?.metrics.refine);
  const usageNote = usage ? remainingNote("refine", usage.cap, usage.used) : "";
  const refine = useStudioRefine();
  const { hasJob, running, review, selectedCv, skipped, message } = refine;
  const results = useRef<HTMLDivElement>(null);
  // The tool's header fills a phone, so bring new suggestions up instead of leaving them below the fold.
  useEffect(() => {
    const top = results.current?.getBoundingClientRect().top;
    if (review && top !== undefined && top > window.innerHeight * 0.6) results.current?.scrollIntoView({ block: "start" });
  }, [review]);
  const previewDialog = useRef<HTMLDialogElement>(null);
  const [previewNotice, setPreviewNotice] = useState("");
  const [instruction, setInstruction] = useState("");
  const [evidence, setEvidence] = useState("");

  if (hydrated && !started) {
    return (
      <div className="v4-empty-state">
        <b>No CV to refine yet</b>
        <p>Add your CV first, then refine it with or without a job description.</p>
        <Link href={V4_COPILOT_HREF} className="v4-link">Open Copilot</Link>
      </div>
    );
  }

  const left = review ? review.changes.length - skipped.size : 0;
  return (
    <div className="v4-stack">
      <V4ToolHero
        eyebrow="Refine"
        title={hasJob ? `Refine for ${label || "this job"}` : "Refine your CV"}
        sub={`${hasJob ? "Rewrites your CV for this role." : "Improve your CV without adding a job description."} Every change is checked against your real experience, and you accept or skip each one.`}
        chips={<>
          <Pill tone={hasJob ? "interview" : "neutral"}>{hasJob ? "Job description from your Studio target" : "No job description yet"}</Pill>
          {usageNote && <Pill>{usageNote}</Pill>}
        </>}
        actions={<>
          <V4CurrentCvPreview dialogRef={previewDialog} notice={previewNotice} onClose={() => setPreviewNotice("")} />
          <Link href={V4_SIMULATE_EDIT_HREF} className="or-btn">{hasJob ? "Change job description" : "Add a job description"}</Link>
        </>}
      >
        <div className="v4-refine-run">
          <label className="v4-form">Instructions (optional)<textarea rows={2} maxLength={INSTRUCTION_MAX} disabled={running} value={instruction} onChange={e => setInstruction(e.target.value)} placeholder="For example, focus on the summary." /></label>
          <button type="button" className="or-btn gold" disabled={running} onClick={() => void refine.run(instruction.trim() ? { instruction: instruction.trim() } : undefined)}>
            {running ? "Refining…" : "Run Refine"}
          </button>
        </div>
      </V4ToolHero>

      <V4JobContext />

      {refine.guided && (
        <section className="v4-refine-changes" aria-label="Guided Studio editing">
          <h2 className="v4-h2">{refine.guided.phase === "choose" ? refine.guided.question : "Confirm facts for " + refine.guided.choice.label}</h2>
          {refine.guided.phase === "choose" ? (
            <div className="occ4-chiprow">
              {refine.guided.choices.map((choice, index) => (
                <button key={index} type="button" className="occ4-chip" disabled={running}
                  onClick={() => void refine.choose(choice, refine.guided?.phase === "choose" ? refine.guided.evidence : undefined)}>
                  {index + 1}. {choice.label}
                </button>
              ))}
            </div>
          ) : (
            <div className="v4-refine-run">
              <label className="v4-form">Confirmed facts
                <textarea rows={3} value={evidence} onChange={event => setEvidence(event.target.value)}
                  placeholder="What did you do, which tools did you use, and what was the outcome?" />
              </label>
              <button type="button" className="or-btn gold" disabled={!evidence.trim() || running}
                onClick={() => { const pending = refine.guided; if (pending?.phase === "evidence") void refine.choose(pending.choice, evidence.trim()); }}>Prepare grounded suggestion</button>
            </div>
          )}
          <button type="button" className="or-btn" onClick={refine.cancelPending}>Cancel request</button>
        </section>
      )}
      {refine.multiPlan && (
        <section className="v4-refine-changes" aria-label="Review grouped edits">
          <h2 className="v4-h2">Prepare {refine.multiPlan.steps.length} independent changes</h2>
          <p className="v4-hint">Up to {refine.multiPlan.paid} AI refinements may use quota. Review each change before applying.</p>
          <button type="button" className="or-btn gold" disabled={running} onClick={() => void refine.generate()}>Generate suggestions</button>
          <button type="button" className="or-btn" onClick={refine.cancelPending}>Cancel</button>
        </section>
      )}
      {running && <V4Progress kind="refine" title="Refining your CV" />}

      {message && <p className="v4-muted" role="status">{message}</p>}

      {review && (
        <div className="v4-refine-review" ref={results}>
          <div className="v4-refine-changes">
            <div className="v4-refine-changes-head">
              <div>
                <h2 className="v4-h2">{review.changes.length} {review.changes.length === 1 ? "change" : "changes"} proposed</h2>
                <span className="v4-hint">Nothing changes in your CV until you apply.</span>
              </div>
              <div className="v4-refine-actions">
                <button type="button" className="or-btn" onClick={refine.acceptAll} disabled={!refine.canAcceptAll}>Accept all</button>
                <button type="button" className="or-btn" onClick={refine.dismiss}>Dismiss</button>
              </div>
            </div>
            <V4ChangeList changes={review.changes} skipped={skipped} onToggle={refine.toggle} />
            <button type="button" className="or-btn gold v4-refine-apply" onClick={() => {
              if (!refine.apply()) return;
              setPreviewNotice(`Applied ${left} ${left === 1 ? "change" : "changes"} to your CV.`);
              previewDialog.current?.showModal();
            }} disabled={left === 0}>
              Apply {left} {left === 1 ? "change" : "changes"}
            </button>
          </div>
          <section className="v4-refine-after" aria-label="CV after the changes">
            <Pill tone="offer">Preview of selected changes</Pill>
            {selectedCv && <V4Paper cv={selectedCv} templateId={templateId} styled inert />}
          </section>
        </div>
      )}
    </div>
  );
}
