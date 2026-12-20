"use client";

import { useRef, useState } from "react";
import type { InterviewFeedback, InterviewQuestion } from "@/lib/occ/interview";
import { answerReady, TURNS, type InterviewContext } from "./interview";
import { fetchFeedback, fetchQuestion } from "./interviewApi";
import { getStorageScopeState, type StorageScopeState } from "@/lib/store/applyStorageScope";
import { currentScope } from "./cvResourceClient";

export type InterviewPhase = "idle" | "asking" | "question" | "reviewing" | "feedback" | "question-error" | "done";

/** A practice stays grounded in the context chosen at start, including retries. */
export function useInterview(ctx: InterviewContext) {
  const [phase, setPhase] = useState<InterviewPhase>("idle");
  const [index, setIndex] = useState(0);
  const [question, setQuestion] = useState<InterviewQuestion | null>(null);
  const [feedback, setFeedback] = useState<InterviewFeedback | null>(null);
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  const [practiceRole, setPracticeRole] = useState("");
  const session = useRef<{ context: InterviewContext; scope: StorageScopeState } | null>(null);
  const lock = useRef(false);
  const pending = useRef(0);
  async function ask(turn: number) {
    if (lock.current) return;
    if (!session.current) {
      session.current = { context: { ...ctx }, scope: getStorageScopeState() };
      setPracticeRole(ctx.description);
    }
    const run = session.current;
    if (!currentScope(run.scope)) return restart();
    lock.current = true; pending.current = turn;
    setError(""); setPhase("asking");
    try {
      const next = await fetchQuestion(run.context, turn);
      if (!currentScope(run.scope)) return restart();
      setQuestion(next); setIndex(turn); setFeedback(null); setAnswer(""); setPhase("question");
    } catch (e) {
      if (!currentScope(run.scope)) return restart();
      setError(e instanceof Error ? e.message : "Interview coaching failed. Try again.");
      setPhase("question-error");
    } finally { lock.current = false; }
  }
  async function submit() {
    const run = session.current;
    if (!run || lock.current || !question || !answerReady(answer)) return;
    if (!currentScope(run.scope)) return restart();
    lock.current = true; setError(""); setPhase("reviewing");
    try {
      const result = await fetchFeedback(run.context, index, question.question, answer);
      if (!currentScope(run.scope)) return restart();
      setFeedback(result); setPhase("feedback");
    } catch (e) {
      if (!currentScope(run.scope)) return restart();
      setError(e instanceof Error ? e.message : "Interview coaching failed. Try again."); setPhase("question");
    } finally { lock.current = false; }
  }
  function next() {
    if (lock.current) return;
    if (index + 1 >= TURNS) return setPhase("done");
    void ask(index + 1);
  }
  function retry() { setFeedback(null); setError(""); setPhase("question"); }
  function restart() {
    session.current = null;
    setQuestion(null); setFeedback(null); setAnswer(""); setError(""); setPracticeRole(""); setIndex(0); setPhase("idle");
  }
  return { phase, index, question, feedback, answer, error, practiceRole, setAnswer, start: () => ask(0), retryQuestion: () => ask(pending.current), submit, next, retry, skip: next, restart };
}
