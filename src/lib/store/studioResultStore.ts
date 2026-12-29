"use client";

import { create } from "zustand";
import { flaggedIds } from "@/lib/ai/claimCheck";
import type { CvChange } from "@/lib/ai/cvDiff";
import type { CoverLetter } from "@/lib/cv/coverLetter";
import type { CVData } from "@/lib/cv/schema";
import { subscribeStorageScope } from "@/lib/store/applyStorageScope";
import type { InterviewFeedback, InterviewQuestion } from "@/lib/occ/interview";
import type { Proposals } from "@/lib/v4/copilotEdits";
import type { InterviewContext } from "@/lib/v4/interview";
import type { StudioContext } from "@/lib/v4/studioContext";
import type { CvEdit } from "@/lib/v4/structuredCvEdit";

/** Who made a result. Studio and Copilot write the same results; neither has a copy of its own. */
export type ResultOrigin = "Studio" | "Copilot";

export interface RefineReview extends StudioContext {
  after: CVData;
  changes: CvChange[];
  edit?: CvEdit;
}
/** `before` moves on as suggestions are applied; `source.before` stays the CV that was reviewed. */
export interface CvReview extends StudioContext {
  source: Extract<Proposals, { kind: "review" }>;
}
export type InterviewPhase = "idle" | "asking" | "question" | "reviewing" | "feedback" | "done";
export interface InterviewSession {
  origin: ResultOrigin;
  phase: InterviewPhase;
  index: number;
  question: InterviewQuestion | null;
  feedback: InterviewFeedback | null;
  answer: string;
  error: string;
  practice: { context: InterviewContext; actorId: string | null; generation: number } | null;
}
export interface LetterDraft {
  letter: CoverLetter;
  cv: CVData;
  templateId: string;
  jobDescription: string;
}

export const idleInterview: InterviewSession = {
  origin: "Studio", phase: "idle", index: 0, question: null, feedback: null, answer: "", error: "", practice: null,
};
const empty = {
  refine: null, skipped: new Set<string>(), review: null, interview: idleInterview, letter: null, letterEdited: false,
  landed: null,
};

interface StudioResultState {
  refine: RefineReview | null;
  /** Refine changes the user chose not to apply. */
  skipped: ReadonlySet<string>;
  review: CvReview | null;
  interview: InterviewSession;
  letter: LetterDraft | null;
  letterEdited: boolean;
  /** A change just approved in Copilot that Studio has not pointed out yet. */
  landed: { cv: CVData; texts: string[] } | null;
  setLanded: (landed: StudioResultState["landed"]) => void;
  setRefine: (refine: RefineReview | null) => void;
  setSkipped: (skipped: ReadonlySet<string>) => void;
  setReview: (review: CvReview | null) => void;
  patchInterview: (patch: Partial<InterviewSession>) => void;
  setLetter: (letter: LetterDraft, edited: boolean) => void;
  /** An approval replaced the CV: finished refine results go, a review continues on the new CV. */
  advance: (before: CVData, after: CVData) => void;
  clear: () => void;
}

/**
 * The latest result of each Studio tool, in memory only. It survives moving between Studio screens
 * and is where Copilot puts its results. An account change clears it.
 */
export const useStudioResults = create<StudioResultState>((set) => ({
  ...empty,
  setRefine: (refine) => set({ refine, skipped: flaggedIds(refine?.changes ?? []) }),
  setSkipped: (skipped) => set({ skipped }),
  setLanded: (landed) => set({ landed }),
  setReview: (review) => set({ review }),
  patchInterview: (patch) => set((s) => ({ interview: { ...s.interview, ...patch } })),
  setLetter: (letter, letterEdited) => set({ letter, letterEdited }),
  advance: (before, after) => set((s) => ({
    ...(s.refine?.before === before ? { refine: null, skipped: new Set<string>() } : {}),
    ...(s.review?.before === before ? { review: { ...s.review, before: after } } : {}),
  })),
  clear: () => set(empty),
}));

// Results belong to the account that made them. The scope is not ready from the moment an account changes.
subscribeStorageScope((scope) => { if (!scope.ready) useStudioResults.getState().clear(); });
