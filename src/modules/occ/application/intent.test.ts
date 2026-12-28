import { expect, it, vi } from "vitest";
import { executeChat } from "./chat";
import { userSupplied } from "../contracts";
import { parseIntentResult } from "../contracts/intent";

const op = { section: "experience", name: "Example", position: 1, action: "replace", value: "32%" };
const edit = { kind: "edit", transition: "start", operations: [op] };
const parse = (result: unknown) => parseIntentResult(JSON.stringify(result), "Use 32%");

it("rejects unknown, conflicting or incomplete fields and the whole batch on one invalid operation", () => {
  for (const invalid of [
    { ...edit, kind: "approve" }, { ...edit, transition: "cancel" }, { ...edit, then: "save" },
    { ...edit, approved: true }, { ...edit, operations: [] }, { ...edit, operations: Array(6).fill(op) },
    { kind: "answer", transition: "start", text: " " }, { kind: "tool", tool: "undo", transition: "start" },
  ]) expect(parse(invalid)).toBeNull();
  for (const invalid of [
    { position: 0 }, { position: 2.5 }, { position: "1" }, { section: "education" }, { role: "" },
    { action: "rewrite" }, { action: "move", value: undefined }, { action: "set" }, { value: "invented" },
    { value: undefined }, { expectedValue: "untrusted" }, { action: "append" }, { from: null },
  ]) expect(parse({ ...edit, operations: [op, { ...op, ...invalid }] })).toBeNull();
});

it("allows independent selectors, literal replacements and separate metered rewrites", () => {
  const batch = { ...edit, then: "cover", operations: [
    op, { action: "rewrite", section: "projects", from: "Shipped product" },
    { action: "set", section: "basics", field: "summary", value: "32%" },
    { action: "move", section: "skills", name: "Languages", position: 1, to: 3 },
    { action: "remove", section: "experience", name: "Other", role: "Engineer", position: 1 },
  ] };
  expect(parse(batch)).toEqual(batch);
});

it("keeps proposal context and full indexed CV separate from user evidence", async () => {
  const task = { proposed: ["Reduced by 10%"], turns: ["Use 32%"] };
  const input = {
    message: "Actually, use my original figure", interpreter: true as const, interview: false,
    history: [{ role: "OCC" as const, text: "Use 90%" }, { role: "you" as const, text: "Unrelated 65%" }],
    cv: "x".repeat(6100) + "Example", description: "Use 45%", task: JSON.stringify(task),
  };
  const correction = { ...edit, transition: "correct", operations: [{ ...op, from: "10%" }] };
  const generate = vi.fn(async (system: string, user: string) => {
    expect(system).toContain("task.proposed");
    expect(JSON.parse(user)).toMatchObject({ task, cv: input.cv, interview: false });
    return JSON.stringify(correction);
  });
  expect(await executeChat(input, { generate })).toEqual({ ok: true, reply: correction });
  // Refused when the one repair attempt is just as wrong.
  const twice = (value: unknown) => generate.mockResolvedValueOnce(JSON.stringify(value)).mockResolvedValueOnce(JSON.stringify(value));
  twice({ ...correction, operations: [{ ...op, from: "old benchmark" }] });
  expect(await executeChat(input, { generate })).toEqual({ ok: false, reason: "invalid-reply" });
  for (const value of ["90%", "10%", "45%", "65%"]) {
    twice({ ...correction, operations: [{ ...op, value }] });
    expect(await executeChat(input, { generate })).toEqual({ ok: false, reason: "invalid-reply" });
  }
  twice(edit);
  expect(await executeChat(input, { generate })).toEqual({ ok: false, reason: "invalid-reply" });
});

it("accepts the user's words with a missing plural, but no new facts, figures or units", () => {
  const source = ["supporting millions of user as SaaS application, 310 ms over 40 runs"];
  for (const value of ["millions of users", "millions of user", "SaaS applications"]) expect(userSupplied(value, source)).toBe(true);
  for (const value of ["billions of users", "millions of paying users", "users of millions", "22 ms", "500 runs", " "]) {
    expect(userSupplied(value, source)).toBe(false);
  }
});

it("takes the wording for a short answer from the earlier turn", () => {
  const result = { kind: "edit", transition: "continue", operations: [{ ...op, name: "Fabrikam", from: "1000 users", value: "millions of users" }] };
  const turns = ["Improve bullet 1 at Fabrikam to capture it as supporting millions of user"];
  expect(parseIntentResult(JSON.stringify(result), "Replace it", turns)).toEqual(result);
  expect(parseIntentResult(JSON.stringify(result), "Replace it")).toBeNull();
});

it("repairs one broken answer, with the same input and no extra prose accepted", async () => {
  const input = { message: "Tidy it", interpreter: true as const, history: [], cv: "", description: "" };
  const good = { kind: "clarify", transition: "start", text: "Which part?", options: ["My summary", "My skills"] };
  const generate = vi.fn(async (system: string) => system.includes("broke the contract") ? JSON.stringify(good) : "Sure, I can do that!");
  expect(await executeChat(input, { generate })).toEqual({ ok: true, reply: good });
  expect(generate).toHaveBeenCalledTimes(2);
});

it("keeps the question but drops choices that are unusable or contain a figure nobody supplied", () => {
  const ask = (options: unknown) => parseIntentResult(JSON.stringify({ kind: "clarify", transition: "start", text: "Which?", options }), "Improve bullet 2", [], [], "310 ms");
  expect(ask(["Use 310 ms", "Rewrite bullet 2"])).toHaveProperty("options");
  for (const bad of [["Say latency fell 40%", "Leave it"], ["Only one"], ["Same", "same"], ["", "x"], "no", Array(6).fill("x")]) {
    expect(ask(bad)).toEqual({ kind: "clarify", transition: "start", text: "Which?" });
  }
});

it("accepts a selection of suggestions only as distinct positive numbers", () => {
  const pick = (picks: unknown) => parseIntentResult(JSON.stringify({ kind: "select", transition: "continue", picks }), "The second one");
  expect(pick([2])).toEqual({ kind: "select", transition: "continue", picks: [2] });
  for (const bad of [[], [0], [2, 2], ["2"], 2]) expect(pick(bad)).toBeNull();
});

it("never takes a question or a bare command as choosing a suggestion", async () => {
  const { acceptsSuggestion } = await import("../contracts/intent");
  for (const said of ["What do you think about the summary for a Staff Backend Engineer?", "Refine", "Review my CV", "Why did you change the summary?",
    "Is the second one better?", "Do you think the summary is good", "Can you explain the second one?"]) expect(acceptsSuggestion(said), said).toBe(false);
  for (const said of ["The summary one is good", "Do the second one", "Can you use the second one?", "Yes, take 1 and 3", "I like the first"]) expect(acceptsSuggestion(said), said).toBe(true);
});
it("asks the model again when it reads a question as a choice, within one reply", async () => {
  const input = { message: "What do you think about the summary?", history: [], cv: "", description: "", interpreter: true as const,
    state: JSON.stringify({ suggestions: { from: "refine", items: [{ n: 1, target: "Summary", wording: "Backend engineer." }] } }) };
  const generate = vi.fn().mockResolvedValueOnce(JSON.stringify({ kind: "select", transition: "continue", picks: [1] }))
    .mockResolvedValueOnce(JSON.stringify({ kind: "answer", transition: "start", text: "It reads senior rather than staff." }));
  expect(await executeChat(input, { generate })).toEqual({ ok: true, reply: { kind: "answer", transition: "start", text: "It reads senior rather than staff." } });
  expect(generate).toHaveBeenCalledTimes(2);
});
it("rejects a suggestion that is not on screen", () => {
  const pick = (open: number[]) => parseIntentResult(JSON.stringify({ kind: "select", transition: "continue", picks: [2] }), "The second one", [], [], "", open);
  expect(pick([1, 2])).not.toBeNull();
  expect(pick([1])).toBeNull();
  expect(pick([])).toBeNull();
});

const offerState = JSON.stringify({ offer: { action: "rewrite your summary and your skills", parts: ["your summary", "your skills"] } });
const ask = (message: string, state?: string) => ({ message, history: [], cv: "", description: "", interpreter: true as const, ...(state ? { state } : {}) });
it("accepts an open offer in any wording, but never from a question or with nothing on offer", async () => {
  const accept = { kind: "accept", transition: "continue" };
  const run = (message: string, reply: object, state?: string) => executeChat(ask(message, state), { generate: async () => JSON.stringify(reply) });
  for (const message of ["yes propose", "propose it", "do that", "yes", "sounds good to me", "sim, avança", "Can you do that?"]) {
    expect(await run(message, accept, offerState), message).toEqual({ ok: true, reply: accept });
  }
  expect(await run("start with the summary", { ...accept, targets: ["summary"] }, offerState)).toEqual({ ok: true, reply: { ...accept, targets: ["summary"] } });
  for (const [message, state] of [["Why the summary?", offerState], ["yes", undefined], ["yes", JSON.stringify({ screen: "Edit" })]] as const) {
    expect(await run(message, accept, state), message).toEqual({ ok: false, reason: "invalid-reply" });
  }
  expect(await run("yes", { ...accept, approved: true }, offerState)).toEqual({ ok: false, reason: "invalid-reply" });
});
it("refuses to show a proposal that does not exist", async () => {
  const show = { kind: "tool", transition: "continue", tool: "show-proposal" };
  expect(await executeChat(ask("start with the summary"), { generate: async () => JSON.stringify(show) })).toEqual({ ok: false, reason: "invalid-reply" });
  expect(await executeChat(ask("start with the summary", JSON.stringify({ awaitingApproval: true })), { generate: async () => JSON.stringify(show) })).toMatchObject({ ok: true });
});
it("keeps advice when its offer is unusable", () => {
  const parseOffer = (offer: unknown) => parseIntentResult(JSON.stringify({ kind: "answer", transition: "start", text: "Tighten it.", offer }), "Advice?");
  expect(parseOffer({ do: "refine", targets: ["summary"] })).toMatchObject({ offer: { do: "refine", targets: ["summary"] } });
  for (const bad of [{ do: "save" }, { do: "match", targets: ["summary"] }, { do: "refine", targets: [] }, { do: "refine", value: "Led" }, "refine"]) {
    expect(parseOffer(bad)).toEqual({ kind: "answer", transition: "start", text: "Tighten it." });
  }
});
it("reads the whole job description, including requirements at the end", async () => {
  const generate = vi.fn(async (...args: [string, string]) => { void args; return JSON.stringify({ kind: "answer", transition: "start", text: "Yes." }); });
  await executeChat({ ...ask("Am I a fit?"), description: `${"Duty.\n".repeat(1500)}Must know Kafka.` }, { generate });
  expect(JSON.parse(generate.mock.calls[0][1]).jobDescription).toContain("Must know Kafka.");
});
