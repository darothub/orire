import { expect, it, vi } from "vitest";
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
