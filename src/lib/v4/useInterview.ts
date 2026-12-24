"use client";

import { getStorageScopeState } from "@/lib/store/applyStorageScope";
import { idleInterview, useStudioResults, type InterviewSession } from "@/lib/store/studioResultStore";
import { useUsageStore } from "@/lib/store/usageStore";
import { TURNS, type InterviewContext } from "./interview";
import { fetchFeedback, fetchQuestion } from "./interviewApi";

export type { InterviewPhase } from "@/lib/store/studioResultStore";

const session = () => useStudioResults.getState().interview;
const patch = (values: Partial<InterviewSession>) => useStudioResults.getState().patchInterview({ ...values, origin: "Studio" });
const waiting = () => session().phase === "asking" || session().phase === "reviewing";
const current = (run: NonNullable<InterviewSession["practice"]>) => {
  const account = getStorageScopeState();
  return account.ready && account.generation === run.generation && account.userId === run.actorId;
};

/**
 * One practice run: five topics, one question at a time, feedback on each
 * answer. Same API and allowance as the Copilot's Interview Coach, which also
 * puts its questions here. The run is kept while the user visits other screens.
 */
export function useInterview(ctx: InterviewContext) {
  const { phase, index, question, feedback, answer, error } = useStudioResults(s => s.interview);

  function restart() { patch(idleInterview); }

  async function ask(turn: number) {
    if (waiting()) return;
    const scope = getStorageScopeState();
    const run = turn === 0 ? { context: { ...ctx }, actorId: scope.userId, generation: scope.generation } : session().practice;
    if (!run || !current(run)) { patch({ error: "Your account changed. Start a new interview." }); return; }
    const previous = session().question;
    patch({ practice: run, error: "", phase: "asking", feedback: null, answer: "" });
    try {
      const next = await fetchQuestion(run.context, turn, "Studio", run.actorId ?? undefined);
      if (!current(run)) return;
      patch({ question: next, index: turn, phase: "question" });
    } catch (e) {
      if (!current(run)) return;
      // Stay where we were: a failed first question returns to the start.
      patch({ error: e instanceof Error ? e.message : "Interview coaching failed. Try again.", phase: previous ? "question" : "idle" });
    } finally {
      if (run.actorId) void useUsageStore.getState().refresh(run.actorId);
    }
  }

  async function submit() {
    const { practice: run, question: asked, index: turn, answer: given } = session();
    if (!asked || waiting() || !run || !current(run)) return;
    patch({ error: "", phase: "reviewing" });
    try {
      const result = await fetchFeedback(run.context, turn, asked.question, given, "Studio", run.actorId ?? undefined);
      if (current(run)) patch({ feedback: result, phase: "feedback" });
    } catch (e) {
      if (current(run)) patch({ error: e instanceof Error ? e.message : "Interview coaching failed. Try again.", phase: "question" });
    }
  }

  function next() {
    if (session().index + 1 >= TURNS) return patch({ phase: "done" });
    void ask(session().index + 1);
  }

  /** Back to the same question with the answer kept, to improve it. */
  function retry() { patch({ feedback: null, error: "", phase: "question" }); }

  return { phase, index, question, feedback, answer, error, setAnswer: (value: string) => patch({ answer: value }),
    start: () => ask(0), submit, next, retry, skip: next, restart };
}
