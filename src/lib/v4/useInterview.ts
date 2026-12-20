"use client";

import { useRef, useState } from "react";
import { getStorageScopeState } from "@/lib/store/applyStorageScope";
import { useUsageStore } from "@/lib/store/usageStore";
import type { InterviewFeedback, InterviewQuestion } from "@/lib/occ/interview";
import { TURNS } from "./interview";
import { fetchFeedback, fetchQuestion } from "./interviewApi";

export type InterviewPhase = "idle" | "asking" | "question" | "reviewing" | "feedback" | "done";

interface Context { description: string; cv: string }

/**
 * One practice run: five topics, one question at a time, feedback on each
 * answer. Same API and allowance as the Copilot's Interview Coach.
 */
export function useInterview(ctx: Context) {
  const [phase, setPhase] = useState<InterviewPhase>("idle");
  const [index, setIndex] = useState(0);
  const [question, setQuestion] = useState<InterviewQuestion | null>(null);
  const [feedback, setFeedback] = useState<InterviewFeedback | null>(null);
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");

  const lock = useRef(false);
  const practice = useRef<{ context: Context; actorId: string | null; generation: number } | null>(null);
  const current = (run: NonNullable<typeof practice.current>) => {
    const account = getStorageScopeState();
    return account.ready && account.generation === run.generation && account.userId === run.actorId;
  };

  async function ask(turn: number) {
    if (lock.current) return;
    const scope = getStorageScopeState();
    if (turn === 0) practice.current = { context: { ...ctx }, actorId: scope.userId, generation: scope.generation };
    const run = practice.current;
    if (!run || !current(run)) { setError("Your account changed. Start a new interview."); return; }
    lock.current = true;
    setError("");
    setPhase("asking");
    setFeedback(null);
    setAnswer("");
    try {
      const next = await fetchQuestion(run.context, turn, "Studio", run.actorId ?? undefined);
      if (!current(run)) { restart(); return; }
      setQuestion(next);
      setIndex(turn);
      setPhase("question");
    } catch (e) {
      if (!current(run)) { restart(); return; }
      setError(e instanceof Error ? e.message : "Interview coaching failed. Try again.");
      // Stay where we were: a failed first question returns to the start.
      setPhase(question ? "question" : "idle");
    } finally {
      lock.current = false;
      if (run.actorId) void useUsageStore.getState().refresh(run.actorId);
    }
  }

  async function submit() {
    const run = practice.current;
    if (!question || lock.current || !run || !current(run)) return;
    lock.current = true;
    setError("");
    setPhase("reviewing");
    try {
      const result = await fetchFeedback(run.context, index, question.question, answer, "Studio", run.actorId ?? undefined);
      if (!current(run)) { restart(); return; }
      setFeedback(result);
      setPhase("feedback");
    } catch (e) {
      if (!current(run)) { restart(); return; }
      setError(e instanceof Error ? e.message : "Interview coaching failed. Try again.");
      setPhase("question");
    } finally {
      lock.current = false;
    }
  }

  function next() {
    if (index + 1 >= TURNS) return setPhase("done");
    void ask(index + 1);
  }

  /** Back to the same question with the answer kept, to improve it. */
  function retry() {
    setFeedback(null);
    setError("");
    setPhase("question");
  }

  function restart() {
    practice.current = null;
    setQuestion(null);
    setFeedback(null);
    setAnswer("");
    setError("");
    setIndex(0);
    setPhase("idle");
  }

  return { phase, index, question, feedback, answer, error, setAnswer, start: () => ask(0), submit, next, retry, skip: next, restart };
}
