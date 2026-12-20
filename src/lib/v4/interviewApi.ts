import type { InterviewFeedback, InterviewQuestion } from "@/lib/occ/interview";
import { fetchForActor } from "@/shared/requestActor";
import { isRunActive, sharedRun } from "@/lib/store/runStore";
import { feedbackRequest, questionRequest, type InterviewContext } from "./interview";

async function post<T>(body: unknown, fallback: string, origin: string, actorId?: string): Promise<T> {
  // Questions and feedback share one slot. Never coalesce unrelated context or
  // issue a second spend while a request from either surface is still running.
  if (isRunActive("v4-interview")) throw new Error("Interview coaching is already running. Wait for it to finish.");
  return sharedRun("v4-interview", origin, async () => {
    const response = await fetchForActor(actorId, "/api/occ/interview", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store",
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : fallback);
    return data as T;
  });
}

/** The interview API client, shared by the v4 Interview page and the Copilot. */
export async function fetchQuestion(ctx: InterviewContext, turn: number, origin = "Studio", actorId?: string): Promise<InterviewQuestion> {
  return (await post<{ question: InterviewQuestion }>(questionRequest(ctx, turn), "Could not start the interview.", origin, actorId)).question;
}

export async function fetchFeedback(ctx: InterviewContext, turn: number, question: string, answer: string, origin = "Studio", actorId?: string): Promise<InterviewFeedback> {
  return (await post<{ feedback: InterviewFeedback }>(feedbackRequest(ctx, turn, question, answer), "Could not review your answer.", origin, actorId)).feedback;
}
