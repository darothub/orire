import { fetchForActor } from "@/shared/requestActor";
import { applyRefinePatch } from "@/lib/ai/refinePatch";
import { applyReviewed } from "@/lib/ai/cvDiff";
import { factGround, findInventedNumbers, parseModelJSON, type GroundingResult } from "@/lib/ai/guardrails";
import { PROVIDERS, type RefineResponse } from "@/lib/ai/types";
import type { ToneProfile } from "@/lib/ai/retone";
import type { CVData } from "@/lib/cv/schema";
import { useSettingsStore } from "@/lib/store/settingsStore";
import { isRunActive, sharedRun } from "@/lib/store/runStore";
import { getStorageScopeState } from "@/lib/store/applyStorageScope";

export type RetoneRunResult =
  | { ok: true; preview: GroundingResult }
  | { ok: false; title: string; body: string; status?: number };

/** A voice rewrite belongs exclusively to its input CV and tone. Never share
 * another caller's response or automatically repeat an uncertain AI request. */
export async function requestRetone(source: CVData, tone: ToneProfile, origin: string, actorId?: string): Promise<RetoneRunResult> {
  if (isRunActive("retone")) return { ok: false, title: "Rewrite in progress", body: "Wait for the other rewrite to finish." };
  return sharedRun<RetoneRunResult>("retone", origin, async () => {
    const scope = getStorageScopeState();
    if (actorId && scope.userId !== actorId) return { ok: false, title: "Workspace changed", body: "Start a new rewrite in your current workspace." };
    const { provider, models } = useSettingsStore.getState();
    try {
      const response = await fetchForActor(actorId ?? scope.userId, "/api/ai/retone", {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({ provider, model: models[provider], cv: source, tone }),
      });
      const data = await response.json() as RefineResponse;
      const now = getStorageScopeState();
      if (now.generation !== scope.generation || now.userId !== scope.userId || now.ready !== scope.ready) {
        return { ok: false, title: "Workspace changed", body: "Start a new rewrite in your current workspace." };
      }
      if (!data?.ok || !data.raw) return {
        ok: false, title: `${PROVIDERS[provider].label} error`,
        body: data?.error?.message ?? "Could not rewrite the CV. Try again in a moment.", status: data?.error?.status ?? response.status,
      };

      // Admit only the fields displayed in the voice rewrite review. Even if
      // the model emits a valid Refine patch, skills, headlines, source IDs and
      // all other facts stay as written. applyReviewed starts from the source.
      const { summary, experience, projects } = parseModelJSON(data.raw);
      const grounded = factGround(source, applyRefinePatch(source, { summary, experience, projects }));
      const cv = applyReviewed(source, grounded.cv, ["title", "skills"]);
      if (findInventedNumbers(source, cv).length) return {
        ok: false, title: "Rewrite needs evidence", body: "The rewrite introduced an unsupported figure. Your CV is unchanged. Choose another tone or try again.",
      };
      return { ok: true, preview: { cv, warnings: grounded.warnings } };
    } catch (error) {
      return { ok: false, title: "Could not rewrite the CV", body: error instanceof Error ? error.message : String(error) };
    }
  });
}
