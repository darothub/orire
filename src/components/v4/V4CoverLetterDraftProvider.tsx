"use client";

import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import { coerceCoverLetter, type CoverLetterTone } from "@/lib/ai/coverLetter";
import type { CoverLetter } from "@/lib/cv/coverLetter";
import { useCVStore } from "@/lib/store/cvStore";
import { useStudioResults, type LetterDraft } from "@/lib/store/studioResultStore";
import { useTargetStore } from "@/lib/store/targetStore";
import { getStorageScopeState } from "@/lib/store/applyStorageScope";
import { currentScope } from "@/lib/v4/cvResourceClient";
import { fetchForActor } from "@/shared/requestActor";

export type { LetterDraft };
type DraftContext = {
  draft: LetterDraft | null;
  tone: CoverLetterTone;
  setTone: (tone: CoverLetterTone) => void;
  running: boolean;
  error: string;
  generate: () => Promise<void>;
  edit: (update: (letter: CoverLetter) => CoverLetter) => void;
};
const Context = createContext<DraftContext | null>(null);

/** One private, in-memory letter draft per authenticated workspace layout.
 * Navigation does not discard an edit or pending request; sign-out/account
 * scope changes unmount this provider. No new persistence is introduced.
 */
export function V4CoverLetterDraftProvider({ actorId, children }: { actorId: string; children: ReactNode }) {
  // Shared with Copilot, which puts the letters it drafts for this CV and job here.
  const draft = useStudioResults(s => s.letter);
  const setDraft = useStudioResults(s => s.setLetter);
  const [tone, setTone] = useState<CoverLetterTone>("professional");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);

  async function generate() {
    if (lock.current) return;
    const scope = getStorageScopeState();
    if (!currentScope(scope) || scope.userId !== actorId) return;
    const { cv, activeTemplate, started, cloudBinding } = useCVStore.getState();
    const jobDescription = useTargetStore.getState().jd.trim();
    if (!started || cloudBinding === undefined || !cv.basics.fullName.trim() || !jobDescription) {
      setError("Prepare your CV and job description first.");
      return;
    }
    lock.current = true;
    setRunning(true);
    setError("");
    try {
      const response = await fetchForActor(actorId, "/api/ai/cover-letter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cv, jobDescription, tone }),
        cache: "no-store",
      });
      const result = await response.json();
      if (!currentScope(scope)) return;
      if (!response.ok || !result?.ok || typeof result.raw !== "string") {
        setError(typeof result?.error?.message === "string" ? result.error.message : "Could not generate the cover letter. Try again.");
        return;
      }
      const letter = coerceCoverLetter(result.raw);
      if (!letter.opening && !letter.body.length && !letter.closing) {
        setError("The provider returned an empty letter. Try again.");
        return;
      }
      setDraft({ letter, cv, templateId: activeTemplate, jobDescription }, false);
    } catch {
      if (currentScope(scope)) setError("Could not generate the cover letter. Try again.");
    } finally {
      lock.current = false;
      if (currentScope(scope)) setRunning(false);
    }
  }

  function edit(update: (letter: CoverLetter) => CoverLetter) {
    if (lock.current) return;
    const old = useStudioResults.getState().letter;
    if (old) setDraft({ ...old, letter: update(old.letter) }, true);
  }

  return <Context.Provider value={{ draft, tone, setTone, running, error, generate, edit }}>{children}</Context.Provider>;
}

export function useV4CoverLetterDraft() {
  const context = useContext(Context);
  if (!context) throw new Error("Cover letter requires the authenticated workspace.");
  return context;
}
