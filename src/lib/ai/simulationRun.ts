import { fetchForActor } from "@/shared/requestActor";
import { coerceSimulatedCV } from "@/lib/ai/simulate";
import { PROVIDERS, type RefineResponse } from "@/lib/ai/types";
import { useSettingsStore } from "@/lib/store/settingsStore";
import { isRunActive, sharedRun } from "@/lib/store/runStore";
import type { CVData } from "@/lib/cv/schema";

export type SimulationRunResult =
  | { ok: true; ideal: CVData }
  | { ok: false; title: string; body: string; status?: number };

/** A synthetic benchmark is never a user CV. Both surfaces use the same
 * metered endpoint and parser, but never share an in-flight result across two
 * potentially different job descriptions. */
export async function requestIdealCandidate(jd: string, origin: string, actorId?: string): Promise<SimulationRunResult> {
  if (!jd.trim()) return { ok: false, title: "Missing job description", body: "Add a job description first." };
  if (isRunActive("simulate")) return { ok: false, title: "Simulation in progress", body: "Wait for the other simulation to finish before starting a new one." };
  return sharedRun<SimulationRunResult>("simulate", origin, async () => {
    const { provider, models } = useSettingsStore.getState();
    try {
      const response = await fetchForActor(actorId, "/api/ai/simulate", {
        method: "POST", headers: { "content-type": "application/json" }, cache: "no-store",
        body: JSON.stringify({ provider, model: models[provider], jobDescription: jd }),
      });
      const data = await response.json() as RefineResponse;
      if (!data.ok || !data.raw) return { ok: false, title: `${PROVIDERS[provider].label} error`, body: data.error?.message ?? "Unknown error.", status: data.error?.status };
      return { ok: true, ideal: coerceSimulatedCV(data.raw) };
    } catch (error) {
      return { ok: false, title: "Could not build the simulation", body: error instanceof Error ? error.message : String(error) };
    }
  });
}
