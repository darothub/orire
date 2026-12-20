"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useCVStore } from "@/lib/store/cvStore";
import { useTargetStore, isIdealStale } from "@/lib/store/targetStore";
import { getStorageScopeState, type StorageScopeState } from "@/lib/store/applyStorageScope";
import { sameWorkspaceJobRef } from "@/modules/applications/contracts";
import { analyzeTone, type ToneLabel, type ToneProfile } from "@/lib/ai/retone";
import { targetMatch } from "@/lib/ai/simulate";
import { scoreGrounding, type GroundingResult } from "@/lib/ai/guardrails";
import { requestRetone } from "@/lib/ai/retoneRun";
import type { CVData } from "@/lib/cv/schema";
import type { RunError } from "@/lib/ai/useSimulateRun";

export const TONE_OPTIONS: ToneLabel[] = ["Executive", "Technical", "Balanced"];

type Phase = "idle" | "running" | "error" | "preview";
type Context = {
  source: CVData;
  target: ReturnType<typeof useTargetStore.getState>;
  scope: StorageScopeState;
};

function matches(context: Context): boolean {
  const account = getStorageScopeState();
  const target = useTargetStore.getState();
  return account.generation === context.scope.generation && account.userId === context.scope.userId &&
    account.ready === context.scope.ready && useCVStore.getState().cv === context.source &&
    target.ideal === context.target.ideal && target.jd === context.target.jd &&
    target.idealJd === context.target.idealJd && target.createdAt === context.target.createdAt &&
    target.jobApplicationId === context.target.jobApplicationId &&
    sameWorkspaceJobRef(target.workspaceJobRef, context.target.workspaceJobRef);
}

/** A tone preview is only valid for the original account, CV and benchmark.
 * Dismissing a preview invalidates the response, not the running server call. */
export function useRetone(ideal: CVData | null, jd: string, origin: string) {
  const cv = useCVStore((s) => s.cv);
  const detected = useMemo<ToneProfile | null>(() => (ideal ? analyzeTone(ideal) : null), [ideal]);
  const [toneLabel, setToneLabel] = useState<ToneLabel | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [err, setErr] = useState<RunError | null>(null);
  const [preview, setPreview] = useState<GroundingResult | null>(null);
  const [showBefore, setShowBefore] = useState(false);
  const base = useRef<Context | null>(null);
  const sequence = useRef(0);
  const lock = useRef(false);
  const activeTone: ToneLabel = toneLabel ?? detected?.label ?? "Balanced";

  function discard() {
    ++sequence.current;
    base.current = null;
    setPreview(null);
    setPhase("idle");
    setShowBefore(false);
    setErr(null);
  }

  useEffect(() => {
    if (!preview || !base.current || matches(base.current)) return;
    base.current = null;
    setPreview(null);
    setPhase("idle");
    setShowBefore(false);
  }, [cv, ideal, jd, preview]);

  function stale() {
    base.current = null;
    setPreview(null);
    setErr({ title: "CV or target changed", body: "Run rewrite again for the current CV and job." });
    setPhase("error");
    setShowBefore(false);
  }

  async function run() {
    if (!detected || lock.current) return;
    const target = useTargetStore.getState();
    if (target.ideal !== ideal || target.jd !== jd || isIdealStale(target)) return stale();
    const context: Context = { source: useCVStore.getState().cv, target, scope: getStorageScopeState() };
    const request = ++sequence.current;
    lock.current = true;
    setPhase("running");
    setErr(null);
    setPreview(null);
    base.current = null;
    setShowBefore(false);
    const result = await requestRetone(context.source, { ...detected, label: activeTone }, origin).finally(() => { lock.current = false; });
    if (request !== sequence.current) return;
    if (!matches(context)) return stale();
    if (!result.ok) {
      setErr({ title: result.title, body: result.body, status: result.status });
      setPhase("error");
      return;
    }
    base.current = context;
    setPreview(result.preview);
    setPhase("preview");
  }

  function apply(): boolean {
    if (!preview || !base.current) return false;
    if (!matches(base.current)) { stale(); return false; }
    useCVStore.getState().applyRefinedCV(preview.cv);
    discard();
    return true;
  }

  return {
    detected, activeTone, setToneLabel, phase, err, preview, showBefore, setShowBefore,
    run, apply, discard,
    previewMatch: preview && ideal ? targetMatch(preview.cv, ideal, jd) : null,
    fidelity: preview ? scoreGrounding(preview) : null,
  };
}
