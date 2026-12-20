"use client";

import { useRef, useState } from "react";
import { useCVStore } from "@/lib/store/cvStore";
import { useTargetStore } from "@/lib/store/targetStore";
import { useUsageStore } from "@/lib/store/usageStore";
import { useIsRunning, useRunOrigin, useRunStore } from "@/lib/store/runStore";
import { remainingNote } from "@/lib/plan/plan";
import { targetMatch } from "@/lib/ai/simulate";
import { requestIdealCandidate } from "@/lib/ai/simulationRun";
import { getStorageScopeState } from "@/lib/store/applyStorageScope";
import { sameWorkspaceJobRef } from "@/modules/applications/contracts";

export interface RunError {
  title: string;
  body: string;
  status?: number;
}

/**
 * Building the ideal candidate for the shared job description. One
 * implementation for every Simulate screen: concurrent requests are blocked across
 * screens, the new target is locked against the live working CV,
 * and the usage mirror is refreshed so remaining simulations show up.
 */
export function useSimulateRun(origin: string) {
  const jd = useTargetStore((s) => s.jd);
  const setTarget = useTargetStore((s) => s.setTarget);
  const requestLock = useRef(false);
  const [phase, setPhase] = useState<"input" | "running" | "error">("input");
  const [err, setErr] = useState<RunError | null>(null);
  const [usageNote, setUsageNote] = useState<string | null>(null);
  const busy = useIsRunning("simulate");
  const startedBy = useRunOrigin("simulate");
  const startedAt = useRunStore((s) => s.active["simulate"]?.startedAt);

  const running = phase === "running" || busy;

  /** Resolves true when a new target was locked. `label` names it (else derived from the role). */
  async function generate(label?: string): Promise<boolean> {
    if (!jd.trim() || requestLock.current || useRunStore.getState().active["simulate"]) return false;
    const initialScope = getStorageScopeState();
    if (!initialScope.ready || !initialScope.userId) return false;
    requestLock.current = true;
    setPhase("running");
    setErr(null);
    try {
      const scope = initialScope;
      const target = useTargetStore.getState();
      const data = await requestIdealCandidate(jd, origin, scope.userId ?? undefined);
      const responseScope = getStorageScopeState();
      if (responseScope.generation !== scope.generation || responseScope.userId !== scope.userId || !responseScope.ready) {
        setErr({ title: "Account changed", body: "The result belongs to a previous account. Please try again." });
        setPhase("error");
        return false;
      }
      if (!data.ok) {
        setErr({ title: data.title, body: data.body, status: data.status });
        setPhase("error");
        return false;
      }
      const now = useTargetStore.getState();
      if (getStorageScopeState().generation !== scope.generation || getStorageScopeState().userId !== scope.userId || !getStorageScopeState().ready || now.jd !== jd ||
          now.jobApplicationId !== target.jobApplicationId || !sameWorkspaceJobRef(now.workspaceJobRef, target.workspaceJobRef) ||
          now.ideal !== target.ideal || now.idealJd !== target.idealJd || now.createdAt !== target.createdAt) {
        setErr({ title: "Job or benchmark changed", body: "The result belongs to the previous context. Run a simulation for the current job when you are ready." });
        setPhase("error");
        return false;
      }
      const built = data.ideal;
      // Baseline and chips use the CV as it is now (edits + applied refine),
      // not a snapshot from when the screen mounted.
      const working = useCVStore.getState().cv;
      const locked = targetMatch(working, built, jd);
      setTarget(built, jd, locked.score, label);
      useCVStore.getState().setSkillSuggestions(locked.gap.missingSkills, built.skills);
      setPhase("input");
      void useUsageStore.getState().refresh(scope.userId ?? undefined).then(() => {
        const currentScope = getStorageScopeState();
        if (currentScope.generation !== scope.generation || currentScope.userId !== scope.userId || !currentScope.ready) return;
        const u = useUsageStore.getState().summary;
        if (u) setUsageNote(remainingNote("simulate", u.metrics.simulate.cap, u.metrics.simulate.used) || null);
      });
      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setErr({ title: "Could not build the simulation", body: msg });
      setPhase("error");
      return false;
    } finally {
      requestLock.current = false;
    }
  }

  return {
    phase,
    err,
    usageNote,
    running,
    /** Another screen started the run we are waiting on. */
    busyElsewhere: busy && phase !== "running",
    startedBy,
    startedAt,
    generate,
    backToInput: () => setPhase("input"),
  };
}
