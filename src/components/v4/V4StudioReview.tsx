"use client";

import { useRef, useState } from "react";
import { Occ4Review } from "@/components/occ4/Occ4Review";
import { LiveDraft } from "@/components/occ4/Occ4Versions";
import { useCVStore } from "@/lib/store/cvStore";
import { useTargetStore } from "@/lib/store/targetStore";
import { getStorageScopeState, type StorageScopeState } from "@/lib/store/applyStorageScope";
import { isRunActive, useIsRunning } from "@/lib/store/runStore";
import { currentScope } from "@/lib/v4/cvResourceClient";
import { cvDataToText } from "@/lib/cv/cvDataToText";
import { runCvReview } from "@/lib/v4/reviewRun";
import { selectedDraft, type Proposals } from "@/lib/v4/copilotEdits";
import type { CVData } from "@/lib/cv/schema";
import { sameWorkspaceJobRef } from "@/modules/applications/contracts";
import { INSTRUCTION_MAX } from "@/lib/ai/taskGuidance";
import "@/components/occ4/occ4.css";

type Review = { request: number; source: Proposals; current: CVData; scope: StorageScopeState; target: ReturnType<typeof useTargetStore.getState> };
function contextMatches(review: Pick<Review, "scope" | "target" | "current">) {
  const target = useTargetStore.getState();
  return currentScope(review.scope) && useCVStore.getState().cv === review.current &&
    target.jd === review.target.jd && target.jobApplicationId === review.target.jobApplicationId &&
    sameWorkspaceJobRef(target.workspaceJobRef, review.target.workspaceJobRef);
}

/** Full CV Review in Studio uses the conversational review service, card and
 * atomic evidence-only selection rules. The live editor is the only write target. */
export function V4StudioReview() {
  const cv = useCVStore(s => s.cv);
  const jd = useTargetStore(s => s.jd);
  const busy = useIsRunning("v4-review");
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef(0);
  const current = useRef<Review | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [instruction, setInstruction] = useState("");
  const [notice, setNotice] = useState("");
  function clear() { ++pending.current; current.current = null; setReview(null); setNotice(""); }
  async function run() {
    if (isRunActive("v4-review")) return;
    clear();
    const request = ++pending.current;
    const context = { current: useCVStore.getState().cv, scope: getStorageScopeState(), target: useTargetStore.getState() };
    if (!currentScope(context.scope)) return setNotice("Wait for your workspace to load.");
    try {
      const advice = await runCvReview(cvDataToText(context.current), context.target.jd,
        instruction.trim() ? { instruction: instruction.trim() } : undefined, "Studio", context.scope.userId ?? undefined);
      if (request !== pending.current || !dialog.current?.open) return;
      if (!contextMatches(context)) return setNotice("The CV or job changed. Run a new review for your current context.");
      const next: Review = { ...context, request, source: { kind: "review", before: context.current, advice, skipped: new Set() } };
      current.current = next; setReview(next);
    } catch (error) {
      if (request === pending.current && currentScope(context.scope)) setNotice(error instanceof Error ? error.message : "Could not review your CV.");
    }
  }
  function apply(picks: number[]) {
    const value = current.current;
    if (!value || !contextMatches(value)) return false;
    const next = selectedDraft({ ...value.source, before: value.current }, picks);
    if (!next) return false;
    useCVStore.getState().applyRefinedCV(next);
    current.current = { ...value, current: next };
    setNotice("Approved changes applied to your Studio CV.");
    return true;
  }
  return <>
    <button type="button" className="or-btn" onClick={() => { clear(); dialog.current?.showModal(); }}>Review CV</button>
    <dialog ref={dialog} className="v4-dialog v4-studio-review" aria-label="Review Studio CV" onClose={clear}>
      <div className="v4-dialog-head"><b>CV review</b><button type="button" className="or-btn" onClick={() => dialog.current?.close()}>Close</button></div>
      <div className="v4-form">
        <p>{jd.trim().length >= 30 ? "Review against your current Studio job description." : "Review your CV without a job description."}</p>
        <label>Instructions (optional)<textarea rows={2} maxLength={INSTRUCTION_MAX} value={instruction} onChange={event => setInstruction(event.target.value)} disabled={busy} placeholder="For example, focus on impact and clarity." /></label>
        <button type="button" className="or-btn or-btn--primary" disabled={busy} onClick={() => void run()}>{busy ? "Reviewing…" : "Run CV review"}</button>
      </div>
      {notice && <p role="status">{notice}</p>}
      {review && review.source.kind === "review" && <LiveDraft.Provider value={cv}>
        <Occ4Review conversation={false} key={review.request} advice={review.source.advice} draft={review.source.before} exclusions={review.source.skipped}
          onToggle={(n, skip) => { if (skip) review.source.skipped?.add(n); else review.source.skipped?.delete(n); }} onApply={apply} />
      </LiveDraft.Provider>}
    </dialog>
  </>;
}
