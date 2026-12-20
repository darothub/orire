import { afterEach, expect, it, vi } from "vitest";
import { fetchFeedback, fetchQuestion } from "./interviewApi";

afterEach(() => vi.unstubAllGlobals());
const ctx = { description: "Engineer working on distributed systems", cv: "Experienced engineer" };
const q = { question: "How do you test a distributed system?", focus: "Testing" };
it("rejects a parallel question or feedback from the other surface and unlocks after completion", async () => {
  let finish!: (value: Response) => void;
  const pending = new Promise<Response>(resolve => { finish = resolve; });
  const request = vi.fn<(url: string, init: RequestInit) => Promise<Response>>().mockReturnValue(pending);
  vi.stubGlobal("fetch", request);
  const first = fetchQuestion(ctx, 0, "Studio", "A");
  await expect(fetchFeedback({ ...ctx, description: "Different context" }, 1, q.question, "My real answer", "Copilot", "A")).rejects.toThrow("already running");
  expect(request).toHaveBeenCalledTimes(1);
  expect(new Headers(request.mock.calls[0][1].headers).get("x-orire-actor")).toBe("A");
  expect(JSON.parse(request.mock.calls[0][1].body as string)).toMatchObject({ mode: "question", description: ctx.description, turnIndex: 0 });
  finish(Response.json({ question: q }));
  expect(await first).toEqual(q);
  request.mockImplementationOnce(async () => Response.json({ question: q }));
  expect(await fetchQuestion(ctx, 1, "Copilot", "A")).toEqual(q);
  expect(request).toHaveBeenCalledTimes(2);
});
it("releases the lock after a rejected API call", async () => {
  const request = vi.fn().mockResolvedValueOnce(Response.json({ error: "Account changed" }, { status: 403 })).mockResolvedValueOnce(Response.json({ question: q }));
  vi.stubGlobal("fetch", request);
  await expect(fetchQuestion(ctx, 0, "Studio", "A")).rejects.toThrow("Account changed");
  expect(await fetchQuestion(ctx, 0, "Copilot", "B")).toEqual(q);
  expect(request).toHaveBeenCalledTimes(2);
});
