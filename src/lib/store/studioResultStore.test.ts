import { beforeEach, expect, it, vi } from "vitest";
const scope = vi.hoisted(() => ({ listener: (_: { ready: boolean }) => {} }));
vi.mock("@/lib/store/applyStorageScope", () => ({ subscribeStorageScope: (l: typeof scope.listener) => { scope.listener = l; } }));
import { sampleCV } from "@/lib/cv/sample";
import { idleInterview, useStudioResults, type LetterDraft, type RefineReview } from "./studioResultStore";

const refine = { before: sampleCV, after: sampleCV, changes: [] } as unknown as RefineReview;
const letter = { letter: {}, cv: sampleCV, templateId: "aurora", jobDescription: "" } as unknown as LetterDraft;
beforeEach(() => useStudioResults.getState().clear());

it("drops every result as soon as the account starts to change", () => {
  const results = useStudioResults.getState();
  results.setRefine(refine); results.setLetter(letter, true); results.patchInterview({ phase: "question", answer: "Private" });
  scope.listener({ ready: true });
  expect(useStudioResults.getState().refine).toBe(refine);
  scope.listener({ ready: false });
  expect(useStudioResults.getState()).toMatchObject({ refine: null, review: null, letter: null, letterEdited: false, interview: idleInterview });
});
it("retires a refine once its CV was replaced, but not one for another CV", () => {
  const next = { ...sampleCV };
  useStudioResults.getState().setRefine(refine);
  useStudioResults.getState().advance(next, sampleCV);
  expect(useStudioResults.getState().refine).toBe(refine);
  useStudioResults.getState().advance(sampleCV, next);
  expect(useStudioResults.getState().refine).toBeNull();
});
