import { fetchForActor } from "@/shared/requestActor";
import type { TaskGuidance } from "@/lib/ai/taskGuidance";
import type { OccAdvice } from "@/lib/occ/recommendations";
import { isRunActive, sharedRun } from "@/lib/store/runStore";

/** Same grounded Career review endpoint for the editor and conversation. */
export async function runCvReview(cv: string, description: string, guidance: TaskGuidance | undefined, origin: string, actorId?: string): Promise<OccAdvice> {
  if (isRunActive("v4-review")) throw new Error("A CV review is already running. Wait for it to finish.");
  return sharedRun("v4-review", origin, async () => {
    const roleReady = description.trim().length >= 30;
    const response = await fetchForActor(actorId, "/api/occ/advise", {
      method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
      body: JSON.stringify({ cv, description: roleReady ? description : "", general: !roleReady, guidance, saveRun: false, useSavedProfile: false }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : data.error?.message ?? "OCC could not analyse your CV.");
    if (!data.advice || !Array.isArray(data.advice.recommendations) || !Array.isArray(data.advice.nextSteps)) throw new Error("OCC could not analyse your CV.");
    return data.advice as OccAdvice;
  });
}
