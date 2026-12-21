"use client";

import { useMemo, useState } from "react";
import { applyReviewed, type CvChange } from "@/lib/ai/cvDiff";
import type { CVData } from "@/lib/cv/schema";
import { useCVStore } from "@/lib/store/cvStore";
import { useTargetStore } from "@/lib/store/targetStore";
import type { CvEdit } from "./structuredCvEdit";
import { previewScopedEdit } from "./scopedRefine";
import { runRefine } from "./refineRun";
import { useIsRunning } from "@/lib/store/runStore";
import { getStorageScopeState, type StorageScopeState } from "@/lib/store/applyStorageScope";
import { currentScope } from "./cvResourceClient";
import { sameWorkspaceJobRef } from "@/modules/applications/contracts";
import type { TaskGuidance } from "@/lib/ai/taskGuidance";

interface Review {
  before: CVData;
  after: CVData;
  changes: CvChange[];
  edit?: CvEdit;
  target: ReturnType<typeof useTargetStore.getState>;
  scope: StorageScopeState;
}

/**
 * Refine from the studio: a full-CV, job-tailored rewrite shown as changes the
 * user accepts or skips. Same metered flow as the Copilot: authorizeRefineRun
 * spends one refine and mints the run token /api/ai/refine requires, and the
 * result is fact-grounded and diffed against the CV as it was when Refine ran.
 */
function contextMatches(before: CVData, target: Review["target"], scope: StorageScopeState) {
  const now = useTargetStore.getState();
  return currentScope(scope) && useCVStore.getState().cv === before && now.jd === target.jd &&
    sameWorkspaceJobRef(now.workspaceJobRef, target.workspaceJobRef) && now.jobApplicationId === target.jobApplicationId;
}

export function useStudioRefine() {
  const jd = useTargetStore((s) => s.jd);
  const applyRefinedCV = useCVStore((s) => s.applyRefinedCV);
  const [localRunning, setRunning] = useState(false);
  const running = useIsRunning("v4-refine") || localRunning;
  const [review, setReview] = useState<Review | null>(null);
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const [message, setMessage] = useState("");

  const hasJob = jd.trim().length > 0;
  const selectedCv = useMemo(() => review ? review.edit
    ? skipped.has(review.changes[0].id) ? review.before : previewScopedEdit(review.before, review.edit)
    : applyReviewed(review.before, review.after, skipped) : null, [review, skipped]);

  async function run(guidance?: TaskGuidance) {
    if (running) return;
    const before = useCVStore.getState().cv;
    const scope = getStorageScopeState();
    const target = useTargetStore.getState();
    if (!currentScope(scope)) return setMessage("Wait for your workspace to load.");
    setRunning(true);
    setMessage("");
    setReview(null);
    setSkipped(new Set());
    const outcome = await runRefine(before, target.jd.trim(), guidance, "Studio");
    if (!contextMatches(before, target, scope)) setMessage("The CV or job changed. Run Refine again for the current context.");
    else if (outcome.kind === "changes") setReview({ ...outcome, target, scope });
    else setMessage(outcome.message);
    setRunning(false);
  }

  function toggle(id: string) {
    setSkipped((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  function apply() {
    if (!review || !selectedCv) return false;
    if (!contextMatches(review.before, review.target, review.scope)) {
      setReview(null); setMessage("The CV or job changed. Run Refine again for the current context."); return false;
    }
    applyRefinedCV(selectedCv);
    setMessage(`Applied ${review.changes.length - skipped.size} of ${review.changes.length} changes.`);
    setReview(null);
    return true;
  }

  function acceptAll() {
    setSkipped(new Set());
  }

  function dismiss() {
    setReview(null);
    setSkipped(new Set());
  }

  return { hasJob, running, review, selectedCv, skipped, message, run, toggle, acceptAll, apply, dismiss };
}
