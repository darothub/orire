import { describe, expect, it } from "vitest";
import { blankCV } from "@/lib/cv/schema";
import { scopedRewriteValue } from "@/lib/ai/scopedRewrite";
import { continuedTask, intentIndex, planIntent, taskContext, type EditRequest, type IntentTask } from "./intentPlan";
import { previewScopedEdit } from "./scopedRefine";

function fixture() {
  const cv = blankCV();
  cv.basics.email = "private@example.test";
  cv.experience = [{ id: "a", company: "Northwind", role: "Engineer", highlights: [
    "Designed an order pipeline.", "Engineered workflows by benchmarking 310 ms across 40 executions.",
  ] }];
  return cv;
}
const operation = { section: "experience", name: "Northwind", position: 2, action: "replace",
  from: "benchmarking 310 ms across 40 executions", value: "Reduced latency by 27%." } as const;
const request: EditRequest = { transition: "start", kind: "edit", operations: [operation] };
const message = "Under Northwind use Reduced latency by 27%. instead of benchmarking 310 ms across 40 executions";

describe("interpreted edits", () => {
  it("revises a proposal against its original snapshot without editing siblings", () => {
    const cv = fixture();
    const result = planIntent(cv, request, [message]);
    if (!("plan" in result)) throw Error(result.error);
    const [step] = result.plan.steps;
    if (!("edit" in step)) throw Error("Expected exact edit");
    const proposal = previewScopedEdit(cv, step.edit)!;
    expect(proposal.experience[0].highlights).toEqual(["Designed an order pipeline.", "Engineered workflows and reduced latency by 27%."]);
    expect(taskContext({ turns: [message], request, proposal, proposed: [proposal.experience[0].highlights[1]] })).toContain("reduced latency by 27%");
    const correction = { ...operation, from: "27%", value: "31%" };
    const updated = planIntent(cv, { ...request, transition: "correct", operations: [correction] }, [message, "Actually 31%"], proposal);
    expect(updated).toMatchObject({ plan: { paid: 0, steps: [{ edit: {
      expectedValue: cv.experience[0].highlights[1], value: "Engineered workflows and reduced latency by 31%.",
    } }] } });
    const wrongTarget = { ...correction, position: 1, from: "pipeline" };
    expect(planIntent(cv, { ...request, transition: "correct", operations: [wrongTarget] }, [message, "Actually 31%"], proposal)).toHaveProperty("error");
    proposal.basics.title = "Another proposed change";
    expect(planIntent(cv, { ...request, transition: "correct", operations: [correction] }, [message, "Actually 31%"], proposal)).toHaveProperty("error");
  });

  it("refuses ambiguous, contradictory or ungrounded edits, including mixed batches", () => {
    const cv = fixture();
    expect(planIntent(cv, request, [message + " in bullet 1"])).toHaveProperty("error");
    expect(planIntent(cv, request, [message + " Designed an order pipeline."])).toHaveProperty("error");
    expect(planIntent(cv, request, ["Northwind: do that"])).toHaveProperty("error");
    expect(planIntent(cv, { ...request, operations: [operation, operation] }, [message])).toHaveProperty("error");
    cv.experience.push({ ...cv.experience[0], id: "b" });
    expect(planIntent(cv, request, [message])).toHaveProperty("error");
  });

  it("keeps contact fields out of the index and routes generated wording to paid Refine", () => {
    const cv = fixture();
    expect(intentIndex(cv, message)).not.toContain(cv.basics.email);
    const result = planIntent(cv, { ...request, operations: [{ section: "experience", name: "Northwind", position: 2, action: "rewrite" }] }, ["Shorten the second Northwind bullet"]);
    expect(result).toMatchObject({ plan: { paid: 1, steps: [{ plan: { request: { mode: "polish", evidence: cv.experience[0].highlights[1] } } }] } });
  });

  it("rejects dropping qualifications, changing units or inventing facts during polishing", () => {
    const input = { mode: "polish", evidence: "We targeted 27% and measured 12% over 40 executions.", instruction: "Shorten" } as const;
    const check = (value: string) => scopedRewriteValue(input, JSON.stringify({ value }));
    expect(check("Targeted 27% and measured 12% over 40 executions.")).toBeTruthy();
    expect(check("Measured 27% and 12% over 40 executions.")).toBeNull();
    expect(check("Targeted 27% and measured 12% over 50 ms.")).toBeNull();
    expect(check("Targeted 27% and measured 15% over 40 executions.")).toBeNull();
  });
});

describe("answers to a clarification about a figure", () => {
  const first = "Improve the second bulletin under Fabrikam experience to capture the application as supporting millions of user as SaaS application";
  const full = "Replace it with support for millions of users";
  const swap = { section: "experience", name: "Fabrikam", position: 2, action: "replace", from: "1000 users", value: "millions of users" } as const;
  const edit = (transition: EditRequest["transition"], op: EditRequest["operations"][number] = swap): EditRequest => ({ kind: "edit", transition, operations: [op] });
  const fabrikam = () => {
    const cv = fixture();
    cv.experience.push({ id: "m", company: "Fabrikam", role: "Engineer", highlights: ["Built reports.", "Built a mobile application serving 1000 users."] });
    return cv;
  };
  const task: IntentTask = { turns: [first], question: "For Fabrikam bullet 2, keep 1000 users or replace it?" };

  it("keeps showing the bullet when the answer does not repeat the employer", () => {
    expect(intentIndex(fabrikam(), "Replace it", task.turns)).toContain("2: Built a mobile application serving 1000 users.");
  });

  it("shows the CV's wording even when the message names no employer, so advice has something to read", () => {
    const cv = fabrikam();
    cv.basics.email = "private@example.test";
    cv.skills = [{ id: "s", category: "Languages", items: ["Kotlin", "Java"] }];
    const index = intentIndex(cv, "What can be done to improve this CV to match the job?");
    expect(index).toContain("1000 users");
    expect(index).toContain("Kotlin");
    expect(index).not.toContain("private@example.test");
    cv.experience.push(...Array.from({ length: 40 }, (_, i) => ({ id: `x${i}`, company: `Contoso ${i}x`, role: "Engineer", highlights: ["y".repeat(300)] })));
    const long = intentIndex(cv, "Improve Contoso 39x");
    expect(long.length).toBeLessThanOrEqual(6000);
    expect(long.startsWith("experience: Contoso 39x")).toBe(true);
    expect(long.split("\n").filter(l => l.startsWith("1: y")).every(l => l.length === 303)).toBe(true);
  });

  it("completes the edit from a two-word answer", () => {
    expect(planIntent(fabrikam(), edit("continue"), [first, "Replace it"])).toMatchObject({ plan: { paid: 0, steps: [{ edit: {
      entryId: "m", index: 1, value: "Built a mobile application serving millions of users.",
    } }] } });
  });

  it("keeps the open task when an answer is mislabelled as a new request", () => {
    const cv = fabrikam();
    expect(continuedTask(cv, task, edit("start"), full)).toBe(task);
    expect(planIntent(cv, edit("start"), [...task.turns, full])).toHaveProperty("plan");
    expect(continuedTask(cv, task, { kind: "clarify", transition: "start", text: "For Fabrikam bullet 2, keep or replace?" }, "Replace it")).toBe(task);
  });

  it("does not carry an open task into a new request, or past a proposal", () => {
    const cv = fabrikam();
    const other = edit("start", { ...swap, name: "Northwind" });
    expect(continuedTask(cv, task, other, "Change Northwind bullet 2")).toBeNull();
    expect(continuedTask(cv, task, edit("start"), "Change Fabrikam bullet 2")).toBeNull();
    expect(continuedTask(cv, task, { kind: "tool", transition: "start", tool: "cover" }, "Write a letter")).toBeNull();
    expect(continuedTask(cv, { ...task, proposal: cv }, edit("start"), full)).toBeNull();
    expect(continuedTask(cv, { turns: [first] }, edit("start"), full)).toBeNull();
  });

  it("explains what did not match", () => {
    const cv = fabrikam();
    const error = (op: object) => planIntent(cv, edit("continue", { ...swap, ...op }), [first, full]);
    expect(error({ from: "5000 users" })).toEqual({ error: expect.stringContaining("Built a mobile application serving 1000 users.") });
    expect(error({ position: 7 })).toEqual({ error: expect.stringContaining("Fabrikam has 2 bullets") });
    cv.experience.push({ ...cv.experience[1], id: "n", role: "Lead" });
    expect(error({})).toEqual({ error: expect.stringContaining("Engineer, Lead"), choose: { op: 0, roles: ["Engineer", "Lead"] } });
  });
});

describe("conversation topic", () => {
  const bullet = (extra: object = {}): EditRequest => ({ transition: "start", kind: "edit", operations: [{ section: "experience", name: "Northwind", position: 2, action: "rewrite", ...extra }] });
  it("accepts the employer the user was just talking about, and only that one", () => {
    const cv = fixture();
    cv.experience.push({ id: "b", company: "Fabrikam", role: "Lead", highlights: ["Ran reviews.", "Built reports."] });
    const plan = (...earlier: string[]) => planIntent(cv, bullet(), ["Make the second bullet stronger"], undefined, earlier);
    expect(plan("What about my Northwind role?")).toHaveProperty("plan");
    expect(plan("What about my Northwind role?", "Is it senior enough?")).toHaveProperty("plan");
    expect(plan()).toHaveProperty("error");
    expect(plan("What about my Northwind role?", "And Fabrikam?")).toHaveProperty("error");
    expect(plan("Compare Northwind and Fabrikam")).toHaveProperty("error");
  });
  it("offers the roles when only the role is missing, and continues with the chosen one", () => {
    const cv = fixture();
    cv.experience.push({ ...cv.experience[0], id: "c", role: "Lead" });
    const asked = planIntent(cv, bullet(), ["Shorten Northwind bullet 2"]);
    expect(asked).toMatchObject({ choose: { op: 0, roles: ["Engineer", "Lead"] } });
    expect(planIntent(cv, bullet({ role: "Lead" }), ["Shorten Northwind bullet 2", "Lead"])).toHaveProperty("plan");
  });
});

it("names both bullets when the number and the pasted wording disagree, and edits neither", () => {
  const cv = blankCV();
  cv.experience = [{ id: "a", company: "Northwind", role: "Engineer", highlights: ["Built weekly sales reports.", "Led the design reviews."] }];
  const result = planIntent(cv, { transition: "start", kind: "edit", operations: [{ section: "experience", name: "Northwind", position: 2, action: "rewrite" }] },
    ["Shorten Northwind bullet 2: Built weekly sales reports."]);
  cv.experience[0].highlights[0] = "Built reports.";
  const rewrite = (said: string) => planIntent(cv, { transition: "start", kind: "edit", operations: [{ section: "experience", name: "Northwind", position: 2, action: "rewrite" }] }, [said]);
  expect(rewrite("Shorten Northwind bullet 2: Built reports.")).toHaveProperty("error");
  expect(rewrite("Shorten Northwind bullet 2 like the one that says built reports. Thanks")).toHaveProperty("plan");
  expect(result).toEqual({ error: expect.stringMatching(/Built weekly sales reports.*Led the design reviews.*Nothing changed/) });
});

it("keeps the skills of a long CV and says which entries were left out", () => {
  const cv = blankCV();
  cv.basics.summary = "Backend engineer.";
  cv.experience = Array.from({ length: 6 }, (_, i) => ({ id: `e${i}`, company: `Employer${i}`, role: "Engineer", highlights: [`Built ${"reliable services ".repeat(90)}${i}.`] }));
  cv.skills = [{ id: "s", category: "Messaging", items: ["RabbitMQ"] }];
  const index = intentIndex(cv, "refine the CV");
  expect(index.length).toBeLessThanOrEqual(6000);
  expect(index).toContain("RabbitMQ");
  expect(index).toMatch(/not shown here, but in the CV: .*experience Employer5/);
});
