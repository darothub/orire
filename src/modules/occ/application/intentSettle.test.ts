import { expect, it, vi } from "vitest";
import { CANCELLED } from "../contracts";
import { executeChat } from "./chat";
import { indexedItem, replyShape, smallestSwap } from "./intentSettle";

const cv = "experience: Northwind (Engineer), 3 items\n1: Built reports.\n2: Led design reviews.\n3: Built delivery workflows by measuring 310 ms across 40 executions.";
const target = { section: "experience", name: "Northwind", position: 3 };
const task = JSON.stringify({ turns: ["Use Reduced latency by 27% for Northwind bullet 3"], proposed: ["Built delivery workflows and reduced latency by 27%."] });
const run = async (message: string, reply: object, extra: object = {}) => {
  const refused = vi.fn();
  const result = await executeChat({ interpreter: true, message, cv, description: "", history: [], ...extra }, { generate: async () => JSON.stringify(reply), refused });
  return { result, refused };
};
const edit = (op: object, transition = "start") => ({ kind: "edit", transition, operations: [{ ...target, ...op }] });
const operation = async (...args: Parameters<typeof run>) => {
  const { result } = await run(...args);
  return result.ok && "kind" in result.reply && result.reply.kind === "edit" ? { ...result.reply.operations[0], transition: result.reply.transition } : result;
};

it("replaces only the words the user quoted, as in the live run", async () => {
  expect(await operation("For Northwind point three, swap measuring 310 ms across 40 executions for Reduced latency by 27%",
    edit({ action: "replace", from: "Built delivery workflows by measuring 310 ms across 40 executions", value: "Reduced latency by 27%" })))
    .toMatchObject({ from: "measuring 310 ms across 40 executions", value: "Reduced latency by 27%" });
});
it("reads a full rewording as the one correction the user gave", async () => {
  expect(await operation("Sorry, that should be 31%", edit({ action: "replace", from: "Reduced latency by 27%", value: "Reduced latency by 31%" }, "correct"), { task }))
    .toMatchObject({ from: "27%", value: "31%", transition: "correct" });
  expect(await operation("Sorry, that should be 31%", edit({ action: "replace", value: "Built delivery workflows and reduced latency by 31%." }, "correct"), { task }))
    .toMatchObject({ from: "27%", value: "31%" });
  // A second change the user never asked for is not a correction.
  expect(await operation("Sorry, that should be 31%", edit({ action: "replace", from: "reduced latency by 27%", value: "halved latency by 31%" }, "correct"), { task }))
    .toEqual({ ok: false, reason: "invalid-reply" });
});
it("keeps a short answer with the question it answers", async () => {
  const users = "experience: Northwind (Engineer), 2 items\n1: Built reports.\n2: Built a mobile application serving 1000 users.";
  const open = JSON.stringify({ turns: ["Improve the second bulletin under Northwind to capture it as supporting millions of user"], question: "Keep 1000 users or replace it?" });
  expect(await operation("Replace it", { kind: "edit", transition: "start", operations: [{ ...target, position: 2, action: "replace", value: "Built a mobile application serving millions of users." }] }, { cv: users, task: open }))
    .toMatchObject({ from: "1000", value: "millions of", transition: "continue" });
});
it("drops wording the model wrote where none is allowed, and never uses it", async () => {
  const shortened = await operation("Remove Northwind bullet 3, sorry, shorten it instead.", edit({ action: "rewrite", value: "Built workflows." }));
  expect(shortened).toMatchObject({ action: "rewrite", position: 3 });
  expect(shortened).not.toHaveProperty("value");
  expect(await operation("Shorten Northwind bullet 3", edit({ action: "replace", value: "Built workflows." }))).toEqual({ ok: false, reason: "invalid-reply" });
});
it("refuses to put the current bullet back in place of the user's new fact", async () => {
  const { result, refused } = await run('Change the Northwind bullet to include "Reduced latency by 27%"\n\nBuilt delivery workflows by measuring 310 ms across 40 executions.',
    edit({ action: "replace", value: "Built delivery workflows by measuring 310 ms across 40 executions." }));
  expect(result).toEqual({ ok: false, reason: "invalid-reply" });
  expect(refused).toHaveBeenCalledTimes(2);
});
it("shows edits for a yes and never approves them", async () => {
  const accept = { kind: "accept", transition: "continue" };
  expect((await run("yes do that", accept, { task })).result).toEqual({ ok: true, reply: { kind: "tool", transition: "continue", tool: "show-proposal" } });
  expect((await run("yes do that", accept)).result).toEqual({ ok: false, reason: "invalid-reply" });
});
it("reads stopping for another task as that task, but not a cancelled edit", async () => {
  expect((await run("Stop practice and draft a cover letter", { kind: "tool", transition: "cancel", tool: "cover" }, { interview: true })).result)
    .toEqual({ ok: true, reply: { kind: "tool", transition: "start", tool: "cover" } });
  const stop = (tool: string, interview: boolean) => run("Stop that", { kind: "tool", transition: "cancel", tool }, { interview });
  expect((await stop("review", false)).result).toEqual({ ok: false, reason: "invalid-reply" });
  expect((await stop("interview", true)).result).toEqual({ ok: false, reason: "invalid-reply" });
  expect((await run("Stop", edit({ action: "rewrite" }, "cancel"))).result).toEqual({ ok: false, reason: "invalid-reply" });
});
it("finds the indexed bullet only when one entry has that name", () => {
  expect(indexedItem(cv, target)).toBe("Built delivery workflows by measuring 310 ms across 40 executions.");
  expect(indexedItem(`${cv}\nexperience: Northwind (Lead), 1 items\n1: Led.`, target)).toBeUndefined();
  expect(indexedItem(cv, { ...target, position: 9 })).toBeUndefined();
  expect(smallestSwap("same words", "same words")).toBeNull();
});
it("logs the shape of a refused reply without any wording", () => {
  const shape = replyShape(JSON.stringify({ ...edit({ action: "replace", value: "Secret employer fact" }), "Secret key name": 1 }));
  expect(shape).toBe("edit start kind,transition,operations,? replace:experience(section,name,position,action,value)");
  expect(replyShape("Secret prose")).toBe("not-json");
});

it("replays the refused edits of the second live run", async () => {
  const bare = { action: "rewrite", section: "experience", name: "Northwind", position: 2 };
  expect(await operation("Make the second bullet shorter", bare)).toEqual({ ...bare, transition: "start" });
  // With edits already proposed, a bare operation could be a new goal or a correction, so it isn't guessed.
  expect(await operation("Make the second bullet shorter", bare, { task })).toEqual({ ok: false, reason: "invalid-reply" });
  const users = { action: "replace", section: "experience", name: "Northwind", position: 2, from: "1000 users", value: "millions of users" };
  const open = JSON.stringify({ turns: ["Improve the second bulletin under Northwind to capture it as supporting millions of user"], question: "Keep 1000 users or replace it?" });
  for (const reply of [{ kind: "continue", transition: "continue", operations: [users] }, { transition: "continue", operations: [users] }]) {
    expect(await operation("Replace it", reply, { task: open })).toEqual({ ...users, transition: "continue" });
  }
  for (const reply of [{ ...edit({ action: "replace", from: "310 ms", value: "31%" }, "correct"), then: "start" },
    { transition: "correct", operations: [{ ...target, action: "replace", from: "Reduced latency by 27%", value: "31%" }] }]) {
    expect(await operation("Sorry, that should be 31%", reply, { task })).toEqual({ ...target, action: "replace", from: "27%", value: "31%", transition: "correct" });
  }
});
it("never guesses which figure is wrong, or starts a cancelled edit", async () => {
  const two = JSON.stringify({ turns: ["x"], proposed: ["Cut latency by 27% and cost by 12%."] });
  const reply = edit({ action: "replace", from: "310 ms", value: "31%" }, "correct");
  expect(await operation("Sorry, that should be 31%", reply, { task: two })).toEqual({ ok: false, reason: "invalid-reply" });
  expect(await operation("Stop", { kind: "cancel", operations: [{ ...target, action: "rewrite" }] })).toEqual({ ok: false, reason: "invalid-reply" });
});
it("asks the model again when it repeats the open offer, and never accepts for the user", async () => {
  const state = JSON.stringify({ offer: { action: "rewrite your summary and your skills", parts: ["your summary", "your skills"] } });
  const again = { kind: "answer", transition: "start", text: "Both are worth refining.", offer: { do: "refine", targets: ["summary", "skills"] } };
  const accept = { kind: "accept", transition: "continue" };
  const ask = async (message: string, ...replies: object[]) => {
    const generate = vi.fn();
    for (const reply of replies) generate.mockResolvedValueOnce(JSON.stringify(reply));
    const result = await executeChat({ interpreter: true, message, cv, description: "", history: [], state }, { generate });
    return { reply: result.ok && result.reply, calls: generate.mock.calls.length };
  };
  expect(await ask("yes propose", again, accept)).toEqual({ reply: accept, calls: 2 });
  expect(await ask("I'm not sure", again, again)).toEqual({ reply: again, calls: 2 });
  expect(await ask("Why the skills?", again)).toEqual({ reply: again, calls: 1 });
  const wider = { ...again, offer: { do: "refine", targets: ["summary", "projects"] } };
  expect(await ask("do the projects too", wider)).toEqual({ reply: wider, calls: 1 });
});
it("keeps \"it\" on the part just discussed", async () => {
  const history = [{ role: "you", text: "What do you think about my summary?" }, { role: "OCC", text: "It reads mid-level." }];
  const reply = { kind: "answer", transition: "start", text: "Lead with ownership.", offer: { do: "refine", targets: ["summary", "experience"] } };
  expect((await run("Make it sound more senior", reply, { history })).result).toMatchObject({ reply: { offer: { targets: ["summary"] } } });
  expect((await run("Make my skills and summary fit that job", reply, { history })).result).toMatchObject({ reply: { offer: { targets: ["summary", "experience"] } } });
});
it("treats a reply that is only a question as a clarification", async () => {
  const text = "What would you like me to change?";
  expect((await run("yes do that", { kind: "answer", transition: "start", text })).result).toEqual({ ok: true, reply: { kind: "clarify", transition: "start", text } });
  expect((await run("yes do that", { kind: "answer", transition: "start", text: `Nothing is waiting. ${text}` })).result).toMatchObject({ reply: { kind: "answer" } });
});

it("replays the third live run", async () => {
  const op = { ...target, action: "replace", from: "measuring 310 ms across 40 executions", value: "Reduced latency by 27%" };
  const waiting = JSON.stringify({ ...JSON.parse(task), request: { kind: "edit", transition: "start", operations: [op] } });
  const shown = { ok: true, reply: { kind: "tool", transition: "continue", tool: "show-proposal" } };
  expect((await run("yes do that", { kind: "edit", transition: "start", operations: [op] }, { task: waiting })).result).toEqual(shown);
  // A different edit, or a next step, is not the one waiting.
  expect((await run("yes do that", edit({ ...op, value: "Reduced latency by 72%" }), { task: waiting })).result).toEqual({ ok: false, reason: "invalid-reply" });

  const history = [{ role: "you", text: "What do you think about my summary?" }, { role: "OCC", text: "It reads mid-level." }];
  const advice = { kind: "answer", transition: "start", text: "The summary is the best place to make it sound more senior. The Northwind experience has room too." };
  const offer = { do: "refine", targets: ["summary"] };
  expect((await run("Make it sound more senior", advice, { history })).result).toEqual({ ok: true, reply: { ...advice, offer } });
  // Not a request for a rewrite, or nothing clear to rewrite: no offer is added.
  expect((await run("I like it", advice, { history })).result).toEqual({ ok: true, reply: advice });
  expect((await run("Make it sound more senior", advice)).result).toEqual({ ok: true, reply: advice });

  const state = JSON.stringify({ offer: { action: "rewrite your summary and your skills", parts: ["your summary", "your skills"] } });
  expect((await run("start with the summary", { kind: "accept", transition: "continue", targets: ["your summary"] }, { state })).result)
    .toEqual({ ok: true, reply: { kind: "accept", transition: "continue", targets: ["summary"] } });
});

it("tries once more before repeating a question the user has answered", async () => {
  const open = JSON.stringify({ turns: ["Improve the second bulletin under Northwind to capture it as supporting millions of user"],
    question: "For Northwind bullet 2, should I keep 1000 users or replace it with millions of users?" });
  const again = { kind: "clarify", transition: "continue", text: "Which version should I use for Northwind bullet 2?", options: ["keep 1000 users", "replace with millions of users"] };
  const act = { kind: "edit", transition: "continue", operations: [{ ...target, position: 2, action: "replace", from: "1000 users", value: "millions of users" }] };
  const ask = async (message: string, ...replies: object[]) => {
    const generate = vi.fn();
    for (const reply of replies) generate.mockResolvedValueOnce(JSON.stringify(reply));
    const result = await executeChat({ interpreter: true, message, cv, description: "", history: [], task: open }, { generate });
    return { reply: result.ok && result.reply, calls: generate.mock.calls.length };
  };
  expect(await ask("Replace it", again, act)).toEqual({ reply: act, calls: 2 });
  expect(await ask("Hmm", again, again)).toEqual({ reply: again, calls: 2 });
  // A new question about something else is asked straight away.
  const other = { ...again, text: "Which Northwind role?", options: ["Engineer", "Lead"] };
  expect(await ask("Replace it", other)).toEqual({ reply: other, calls: 1 });
});

it("accepts a cancel with no words, as in the first GPT-6 Luna run", async () => {
  const generate = vi.fn(async () => '{"kind":"answer","transition":"cancel","text":""}');
  expect(await executeChat({ interpreter: true, message: "Scrap that idea", cv, description: "", history: [], task }, { generate }))
    .toEqual({ ok: true, reply: { kind: "answer", transition: "cancel", text: CANCELLED } });
  expect(generate).toHaveBeenCalledTimes(1);
  // Any other empty answer still says nothing, so it is refused.
  expect((await run("Why?", { kind: "answer", transition: "continue", text: "" })).result).toEqual({ ok: false, reason: "invalid-reply" });
});

it("offers a rewrite of whole sections instead of refusing it as an edit", async () => {
  const said = "Improve the summary and tighten the skills section";
  const summary = { action: "rewrite", section: "basics", field: "summary" };
  const offers = async (message: string, ...operations: object[]) => {
    const { result } = await run(message, { kind: "edit", transition: "start", operations });
    return result.ok && "offer" in result.reply ? result.reply.offer : result;
  };
  for (const skills of [{}, { name: "Languages" }, { name: "skills" }]) {
    expect(await offers(said, summary, { action: "rewrite", section: "skills", ...skills })).toEqual({ do: "refine", targets: ["summary", "skills"] });
  }
  const refused = { ok: false, reason: "invalid-reply" };
  // One group of skills isn't widened to all of them, and a named bullet isn't widened to its employer.
  expect(await offers("Tighten my Languages skills", { action: "rewrite", section: "skills", name: "Languages" })).toEqual(refused);
  expect(await offers("Shorten bullet 3 and the skills", { ...target, action: "rewrite" }, { action: "rewrite", section: "skills" })).toEqual(refused);
  expect(await offers("Improve the summary", summary)).toMatchObject({ reply: { kind: "edit" } });
});

it("asks once more when an answer doesn't state its next step, in any language", async () => {
  const message = "melhora o resumo e arruma as competências";
  const advice = { kind: "answer", transition: "start", text: "O resumo devia destacar sistemas distribuídos." };
  const offer = { do: "refine", targets: ["summary", "skills"] };
  const ask = async (...replies: (object | null)[]) => {
    const generate = vi.fn();
    for (const reply of replies) generate.mockResolvedValueOnce(reply && JSON.stringify(reply));
    const result = await executeChat({ interpreter: true, message, cv, description: "", history: [] }, { generate });
    return { reply: result.ok && result.reply, calls: generate.mock.calls.length };
  };
  expect(await ask(advice, { ...advice, offer })).toEqual({ reply: { ...advice, offer }, calls: 2 });
  expect(await ask({ ...advice, offer: { do: "rewrite" } }, { ...advice, offer })).toEqual({ reply: { ...advice, offer }, calls: 2 });
  expect(await ask({ ...advice, offer })).toEqual({ reply: { ...advice, offer }, calls: 1 });
  // Said on purpose, so it is final and the word itself never reaches the app.
  expect(await ask({ ...advice, offer: "none" })).toEqual({ reply: advice, calls: 1 });
  // A failed second try never costs the user the first answer.
  for (const second of [advice, { kind: "nonsense" }, null]) expect(await ask(advice, second)).toEqual({ reply: advice, calls: 2 });
  const stop = { kind: "answer", transition: "cancel", text: "Ok." };
  expect(await ask(stop)).toEqual({ reply: stop, calls: 1 });
});
