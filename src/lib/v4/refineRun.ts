import { fetchForActor } from "@/shared/requestActor";
import { authorizeRefineRun } from "@/app/actions/refine";
import { applyRefinePatch } from "@/lib/ai/refinePatch";
import { parseModelJSON, factGround } from "@/lib/ai/guardrails";
import type { TaskGuidance } from "@/lib/ai/taskGuidance";
import { refineScope } from "./copilotTask";
import { applyReviewed, diffCv, type CvChange } from "@/lib/ai/cvDiff";
import type { CVData } from "@/lib/cv/schema";
import { useSettingsStore } from "@/lib/store/settingsStore";
import { sharedRun, isRunActive } from "@/lib/store/runStore";
import { getStorageScopeState } from "@/lib/store/applyStorageScope";

export type RefineOutcome =
  | { kind: "changes"; before: CVData; after: CVData; changes: CvChange[] }
  | { kind: "none"; message: string }
  | { kind: "stopped"; message: string };

export const REFINE_NO_CHANGES = "Your CV already reads well for this role. Refine suggested no changes.";

/**
 * The one Refine run, used by the CV Studio and the Copilot: authorizeRefineRun
 * spends one refine and mints the run token /api/ai/refine requires, then the
 * result is fact-grounded and diffed against the CV as it was when Refine ran.
 */
export async function runRefine(before: CVData, jobDescription: string, guidance?: TaskGuidance, origin = "Copilot", actorId?: string): Promise<RefineOutcome> {
  if (isRunActive("v4-refine")) return { kind: "stopped", message: "A Refine run is already in progress. Wait for it to finish." };
  return sharedRun<RefineOutcome>("v4-refine", origin, async () => {
    try {
      const account = getStorageScopeState();
      if (actorId && (!account.ready || account.userId !== actorId)) return { kind: "stopped", message: "Your account changed. Start again in the current workspace." };
      const sameAccount = () => {
        const now = getStorageScopeState();
        return now.generation === account.generation && now.ready === account.ready && now.userId === account.userId;
      };
      const scope = refineScope(before, guidance);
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
        body: JSON.stringify({ provider, model, jobDescription, cv: before, runToken: authz.token, facts: [], guidance, general: jobDescription === "" }),
        cache: "no-store",
      });
      const data = await response.json();
      if (!sameAccount()) return { kind: "stopped", message: "Your account changed. Start again in the current workspace." };
      if (!data?.ok || !data.raw) {
        return { kind: "stopped", message: typeof data?.error?.message === "string" ? data.error.message : "Couldn’t refine the CV. Try again in a moment." };
      }
      const candidate = factGround(before, applyRefinePatch(before, parseModelJSON(data.raw))).cv;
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
