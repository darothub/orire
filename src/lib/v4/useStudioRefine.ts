"use client";

import { useMemo, useState } from "react";
import { flaggedIds } from "@/lib/ai/claimCheck";
import { applyReviewed } from "@/lib/ai/cvDiff";
import type { CVData } from "@/lib/cv/schema";
import { useCVStore } from "@/lib/store/cvStore";
import { useTargetStore } from "@/lib/store/targetStore";
import type { CvEdit } from "./structuredCvEdit";
import { previewScopedEdit } from "./scopedRefine";
import { runRefine, prepareGroupedCvEdits } from "./refineRun";
import { startGuidedEdit, resolveGuidedChoice, planMultiEdit, type GuidedChoice, type GuidedEdit, type MultiEditPlan } from "./guidedCvEdit";
import { explicitCvEdit } from "./scopedRefine";
import { scopedEditPreviews } from "./scopedEditPreview";
import { packCvEdits } from "./structuredCvEdit";
import { useIsRunning } from "@/lib/store/runStore";
import { useStudioResults } from "@/lib/store/studioResultStore";
import { currentScope } from "./cvResourceClient";
import { contextMatches, studioContext, useContextMatches, type StudioContext } from "./studioContext";
import type { TaskGuidance } from "@/lib/ai/taskGuidance";

/**
 * Refine from the studio: a full-CV, job-tailored rewrite shown as changes the
 * user accepts or skips. Same metered flow as the Copilot: authorizeRefineRun
 * spends one refine and mints the run token /api/ai/refine requires, and the
 * result is fact-grounded and diffed against the CV as it was when Refine ran.
 */
export function useStudioRefine() {
  const jd = useTargetStore((s) => s.jd);
  const applyRefinedCV = useCVStore((s) => s.applyRefinedCV);
  const [localRunning, setRunning] = useState(false);
  const running = useIsRunning("v4-refine") || localRunning;
  // Copilot's Refine lands here too, and the review stays while the user visits other screens.
  const stored = useStudioResults((s) => s.refine);
  const skipped = useStudioResults((s) => s.skipped);
  const setReview = useStudioResults((s) => s.setRefine);
  const setSkipped = useStudioResults((s) => s.setSkipped);
  const reviewValid = useContextMatches(stored);
  const review = reviewValid ? stored : null;
  const [note, setMessage] = useState("");
  const message = note || (stored && !reviewValid ? "Your CV or job changed after these suggestions were made. Run Refine again for the current ones." : "");
  const [pending, setPending] = useState<(StudioContext & { guided?: GuidedEdit; multi?: MultiEditPlan }) | null>(null);
  const pendingValid = useContextMatches(pending);
  const guided = pendingValid ? pending?.guided ?? null : null;
  const multiPlan = pendingValid ? pending?.multi ?? null : null;

  const hasJob = jd.trim().length > 0;
  const selectedCv = useMemo(() => {
    if (!review) return null;
    if (!review.edit) return applyReviewed(review.before, review.after, skipped);
    const edits = review.edit.kind === "batch" ? review.edit.edits : [review.edit];
    const accepted = edits.filter((_, i) => !skipped.has(review.changes[i]?.id));
    const selected = packCvEdits(accepted);
    return selected ? previewScopedEdit(review.before, selected) : review.before;
  }, [review, skipped]);

  function showEdit(before: CVData, edit: CvEdit, target: StudioContext["target"], scope: StudioContext["scope"]) {
    const after = previewScopedEdit(before, edit);
    const previews = after && scopedEditPreviews(before, after, edit);
    if (!after || !previews?.length) { setMessage("No safe change could be previewed. Your CV is unchanged."); return; }
    setReview({ before, after, edit, target, scope, changes: previews.map((p, i) => ({
      id: "scoped:" + i, kind: "scoped" as const, label: p.label, before: [p.oldText || "Not present"], after: [p.newText || "Removed"],
    })) });
  }

  async function execute(before: CVData, target: StudioContext["target"], scope: StudioContext["scope"], guidance?: TaskGuidance, chosen?: Parameters<typeof runRefine>[5]) {
    setRunning(true);
    setMessage("");
    setReview(null);
    const outcome = await runRefine(before, target.jd.trim(), guidance, "Studio", scope.userId ?? undefined, chosen);
    if (!contextMatches({ before, target, scope })) setMessage("The CV or job changed. Run Refine again for the current context.");
    else if (outcome.kind === "changes") setReview({ ...outcome, target, scope });
    else setMessage(outcome.message);
    setRunning(false);
  }

  async function choose(choice: GuidedChoice, evidence?: string) {
    if (!pendingValid || !guided || running) { setPending(null); setMessage("Your CV or job changed. Start again."); return; }
    const result = resolveGuidedChoice(guided, choice, evidence);
    if (result.kind === "evidence") {
      setPending({ ...pending!, guided: result.state }); setMessage(result.message); return;
    }
    setPending(null);
    if (result.kind === "confirmation") {
      showEdit(pending!.before, result.edit, pending!.target, pending!.scope); return;
    }
    if (result.kind === "message") { setMessage(result.message); return; }
    await execute(pending!.before, pending!.target, pending!.scope, undefined, result.plan);
  }

  async function generate() {
    if (!pendingValid || !multiPlan || running) { setPending(null); setMessage("Your CV or job changed. Start again."); return; }
    const { before, target, scope } = pending!;
    const plan = multiPlan;
    setPending(null);
    setRunning(true);
    setMessage("");
    const outcome = await prepareGroupedCvEdits(plan, () => contextMatches({ before, target, scope }), scope.userId ?? undefined);
    if (!contextMatches({ before, target, scope })) setMessage("Your CV or job changed. No edits were applied.");
    else if (outcome.kind === "changes") setReview({ ...outcome, target, scope });
    else setMessage(outcome.message);
    setRunning(false);
  }

  async function run(guidance?: TaskGuidance) {
    if (running) return;
    const { before, target, scope } = studioContext();
    if (!currentScope(scope)) return setMessage("Wait for your workspace to load.");
    setPending(null);
    setMessage("");
    setReview(null);
    const instruction = guidance?.instruction?.trim() ?? "";
    if (instruction) {
      const multi = planMultiEdit(before, instruction);
      if (multi.kind === "invalid") { setMessage(multi.message); return; }
      if (multi.kind === "ready") {
        setPending({ before, target, scope, multi: multi.plan });
        setMessage("Review the proposed batch before generating. Nothing is applied automatically."); return;
      }
      const guidedStart = startGuidedEdit(before, instruction);
      if (guidedStart.kind === "guided") {
        setPending({ before, target, scope, guided: guidedStart.state });
        setMessage(guidedStart.message); return;
      }
      if (guidedStart.kind === "message") { setMessage(guidedStart.message); return; }
      const direct = explicitCvEdit(before, instruction);
      if (direct.kind === "edit") { showEdit(before, direct.edit, target, scope); return; }
      if (direct.kind === "clarify") { setMessage("Specify the exact entry and confirmed value. No broad rewrite was started."); return; }
    }
    await execute(before, target, scope, guidance);
  }

  function toggle(id: string) {
    const next = new Set(skipped);
    if (!next.delete(id)) next.add(id);
    setSkipped(next);
  }

  function apply() {
    if (!review || !selectedCv) return false;
    if (!contextMatches(review)) {
      setReview(null); setMessage("The CV or job changed. Run Refine again for the current context."); return false;
    }
    applyRefinedCV(selectedCv);
    setMessage(`Applied ${review.changes.length - skipped.size} of ${review.changes.length} changes.`);
    setReview(null);
    return true;
  }

  /** Flagged changes are accepted one at a time, so this leaves the ones still skipped. */
  const heldBack = new Set([...flaggedIds(review?.changes ?? [])].filter(id => skipped.has(id)));
  function acceptAll() {
    setSkipped(heldBack);
  }

  function dismiss() {
    setReview(null);
  }

  return { hasJob, running, review, selectedCv, skipped, message, run, toggle, acceptAll, canAcceptAll: skipped.size > heldBack.size, apply, dismiss,
    guided, multiPlan, choose, generate, cancelPending: () => { setPending(null); setMessage("Request cancelled."); } };
}
