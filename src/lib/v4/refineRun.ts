import { fetchForActor } from "@/shared/requestActor";
import { authorizeRefineRun } from "@/app/actions/refine";
import { applyRefinePatch } from "@/lib/ai/refinePatch";
import { parseModelJSON, factGround } from "@/lib/ai/guardrails";
import type { TaskGuidance } from "@/lib/ai/taskGuidance";
import { bulletRewriteEdit, focusedBulletInput, previewScopedEdit, resolveBulletScope } from "./scopedRefine";
import { isAtomicCvEdit, packCvEdits, type AtomicCvEdit, type CvEdit } from "./structuredCvEdit";
import { scopedEditPreview, scopedEditPreviews } from "./scopedEditPreview";
import type { MultiEditPlan } from "./guidedCvEdit";
import { resolveEvidenceEdit, type EvidencePlan } from "./evidenceScopedEdit";
import { scopedRewriteValue } from "@/lib/ai/scopedRewrite";
import { refineScope } from "./copilotTask";
import { applyReviewed, diffCv, type CvChange } from "@/lib/ai/cvDiff";
import type { CVData } from "@/lib/cv/schema";
import { useSettingsStore } from "@/lib/store/settingsStore";
import { sharedRun, isRunActive } from "@/lib/store/runStore";
import { getStorageScopeState } from "@/lib/store/applyStorageScope";

export type RefineOutcome =
  | { kind: "changes"; before: CVData; after: CVData; changes: CvChange[]; edit?: CvEdit }
  | { kind: "none"; message: string }
  | { kind: "stopped"; message: string };

export const REFINE_NO_CHANGES = "Your CV already reads well for this role. Refine suggested no changes.";

/**
 * The one Refine run, used by the CV Studio and the Copilot: authorizeRefineRun
 * spends one refine and mints the run token /api/ai/refine requires, then the
 * result is fact-grounded and diffed against the CV as it was when Refine ran.
 */
export async function runRefine(before: CVData, jobDescription: string, guidance?: TaskGuidance, origin = "Copilot", actorId?: string, chosen?: EvidencePlan): Promise<RefineOutcome> {
  if (isRunActive("v4-refine")) return { kind: "stopped", message: "A Refine run is already in progress. Wait for it to finish." };
  return sharedRun<RefineOutcome>("v4-refine", origin, async () => {
    try {
      const account = getStorageScopeState();
      if (actorId && (!account.ready || account.userId !== actorId)) return { kind: "stopped", message: "Your account changed. Start again in the current workspace." };
      const sameAccount = () => {
        const now = getStorageScopeState();
        return now.generation === account.generation && now.ready === account.ready && now.userId === account.userId;
      };
      const targeted = chosen ?? resolveEvidenceEdit(before, guidance?.instruction ?? "");
      if (targeted.kind === "clarify") return { kind: "stopped", message: targeted.message };
      if (targeted.kind !== "edit" && /^(?:please |can you |could you )?(?:add|append|insert|delete|remove|move|merge|create|deduplicate)\b/i.test(guidance?.instruction ?? "")) {
        return { kind: "stopped", message: "For an addition or removal, specify the exact entry and wording in Copilot or use the Studio editor. No existing content was changed." };
      }
      const focus = targeted.kind === "edit" ? { kind: "general" as const } : resolveBulletScope(before, guidance?.instruction ?? "", guidance?.previousInstruction);
      if (focus.kind === "clarify") return { kind: "stopped", message: "Please identify one bullet by its exact text, or name the employer or project and bullet number. To add a bullet, provide its exact wording in Copilot: Add bullet to Employer: your wording." };
      const scope = targeted.kind === "edit" || focus.kind === "bullet" ? undefined : refineScope(before, guidance);
      const input = focus.kind === "bullet" ? focusedBulletInput(before, focus.target) : before;
      const task = focus.kind === "bullet" ? { instruction: `Rewrite only the isolated bullet at ${focus.target.section} ref ${focus.target.ref}. Return exactly one highlight for that entry, using only its existing facts and substantive words. ` + (guidance?.instruction ?? "").slice(0, 700) } : guidance;
      if (scope?.size === 0) return { kind: "stopped", message: "Which section should I refine? Name a summary, headline, skill section, employer or project from your CV." };
      const { provider, models } = useSettingsStore.getState();
      const model = models[provider] ?? "";
      const authz = await authorizeRefineRun([{ provider, model }], actorId ?? account.userId ?? undefined);
      if (!authz.ok || !authz.token) {
        return { kind: "stopped", message: authz.block ? `${authz.block.title}: ${authz.block.body}` : "Refine isn’t available on your plan." };
      }
      if (!sameAccount()) return { kind: "stopped", message: "Your account changed. Start again in the current workspace." };
      const response = await fetchForActor(actorId ?? account.userId, "/api/ai/refine", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(targeted.kind === "edit"
          ? { provider, model, jobDescription: "", general: true, runToken: authz.token, scoped: targeted.request }
          : { provider, model, jobDescription, cv: input, runToken: authz.token, facts: [], guidance: task, general: jobDescription === "" }),
        cache: "no-store",
      });
      const data = await response.json();
      if (!sameAccount()) return { kind: "stopped", message: "Your account changed. Start again in the current workspace." };
      if (!data?.ok || !data.raw) {
        return { kind: "stopped", message: typeof data?.error?.message === "string" ? data.error.message : "Couldn’t refine the CV. Try again in a moment." };
      }
      if (targeted.kind === "edit") {
        const value = scopedRewriteValue(targeted.request, data.raw);
        const edit = value ? targeted.makeEdit(value) : null;
        const after = edit && previewScopedEdit(before, edit);
        const preview = edit && after && scopedEditPreview(before, after, edit);
        if (!edit || !after || !preview) return { kind: "none", message: "No safe improvement was returned. Your CV is unchanged." };
        const request = targeted.request;
        const evidence = request.mode === "achievement" ? request.evidence : request.mode === "augment" ? request.addition : undefined;
        return { kind: "changes", before, after, edit, changes: [{
          id: "scoped", kind: "scoped", label: preview.label, before: [preview.oldText || "Not present"], after: [preview.newText],
          ...(evidence ? { evidence } : {}),
        }] };
      }
      const patch = parseModelJSON(data.raw);
      if (focus.kind === "bullet") {
        const edit = bulletRewriteEdit(focus.target, patch);
        const after = edit && previewScopedEdit(before, edit);
        const preview = edit && after && scopedEditPreview(before, after, edit);
        const changes = after ? diffCv(before, after) : [];
        return edit && after && preview && changes.length === 1 ? {
          kind: "changes", before, after, edit,
          changes: [{ ...changes[0], label: preview.label, before: [preview.oldText], after: [preview.newText] }],
        } : { kind: "none", message: "No safe single-bullet rewrite was returned. Your existing bullets are unchanged." };
      }
      const candidate = factGround(before, applyRefinePatch(before, patch)).cv;
      const outside = scope ? diffCv(before, candidate).filter(change => !scope.has(change.id)) : [];
      const after = scope ? applyReviewed(before, candidate, outside.map(c => c.id)) : candidate;
      const changes = diffCv(before, after);
      if (!jobDescription && !changes.length) return { kind: "none", message: "No wording changes suggested for this CV." };
      if (scope && !changes.length) return { kind: "none", message: "There were no supported changes within the requested scope. Your CV is unchanged." };
      return changes.length === 0 ? { kind: "none", message: REFINE_NO_CHANGES } : { kind: "changes", before, after, changes };
    } catch {
      return { kind: "stopped", message: "Couldn’t run Refine. Try again in a moment." };
    }
  });
}

/** Prepare an all-or-nothing group before exposing a selectable proposal.
 * A completed AI call may consume quota, but no CV write occurs here. */
export async function prepareGroupedCvEdits(plan: MultiEditPlan, current: () => boolean, actorId?: string): Promise<RefineOutcome> {
  const before = plan.before;
  const stopped = (message: string): RefineOutcome => ({ kind: "stopped", message });
  const changed = () => stopped("Your CV or account changed. No grouped edits were applied.");
  const failure = "Could not prepare every edit safely. No grouped edits were applied.";
  try {
    const edits: AtomicCvEdit[] = [];
    const evidence: (string | undefined)[] = [];
    for (const step of plan.steps) {
      if (!current()) return changed();
      if ("edit" in step) { edits.push(step.edit); evidence.push(undefined); continue; }
      const result = await runRefine(before, "", undefined, "Copilot", actorId, step.plan);
      if (result.kind !== "changes" || !isAtomicCvEdit(result.edit) || result.changes.length !== 1) {
        return stopped(failure + (result.kind !== "changes" ? " " + result.message : ""));
      }
      edits.push(result.edit); evidence.push(result.changes[0].evidence);
    }
    if (!current()) return changed();
    const edit = packCvEdits(edits);
    const after = edit && previewScopedEdit(before, edit);
    const previews = edit && after && scopedEditPreviews(before, after, edit);
    if (!edit || !after || !previews || previews.length !== edits.length) return stopped("The selected edits conflict or are no longer valid. Nothing was applied.");
    const changes: CvChange[] = previews.map((p, i) => ({ id: "scoped:" + i, kind: "scoped", label: p.label, before: [p.oldText || "Not present"], after: [p.newText || "Removed"], ...(evidence[i] ? { evidence: evidence[i] } : {}) }));
    return { kind: "changes", before, after, changes, edit };
  } catch { return stopped(failure); }
}
