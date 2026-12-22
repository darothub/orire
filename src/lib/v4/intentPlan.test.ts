import { describe, expect, it } from "vitest";
import { blankCV } from "@/lib/cv/schema";
import { scopedRewriteValue } from "@/lib/ai/scopedRewrite";
import { intentIndex, planIntent, taskContext, type EditRequest } from "./intentPlan";
import { previewScopedEdit } from "./scopedRefine";

function fixture() {
  const cv = blankCV();
  cv.basics.email = "private@example.test";
  cv.experience = [{ id: "a", company: "Mastercard", role: "Engineer", highlights: [
    "Designed an order pipeline.", "Engineered workflows by benchmarking 225 ms across 50 executions.",
  ] }];
  return cv;
}
const operation = { section: "experience", name: "Mastercard", position: 2, action: "replace",
  from: "benchmarking 225 ms across 50 executions", value: "Reduced latency by 32%." } as const;
const request: EditRequest = { transition: "start", kind: "edit", operations: [operation] };
const message = "Under Mastercard use Reduced latency by 32%. instead of benchmarking 225 ms across 50 executions";

describe("interpreted edits", () => {
  it("revises a proposal against its original snapshot without editing siblings", () => {
    const cv = fixture();
    const result = planIntent(cv, request, [message]);
    if (!("plan" in result)) throw Error(result.error);
    const [step] = result.plan.steps;
    if (!("edit" in step)) throw Error("Expected exact edit");
    const proposal = previewScopedEdit(cv, step.edit)!;
    expect(proposal.experience[0].highlights).toEqual(["Designed an order pipeline.", "Engineered workflows and reduced latency by 32%."]);
    expect(taskContext({ turns: [message], request, proposal, proposed: [proposal.experience[0].highlights[1]] })).toContain("reduced latency by 32%");
    const correction = { ...operation, from: "32%", value: "31%" };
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
    expect(planIntent(cv, request, ["Mastercard: do that"])).toHaveProperty("error");
    expect(planIntent(cv, { ...request, operations: [operation, operation] }, [message])).toHaveProperty("error");
    cv.experience.push({ ...cv.experience[0], id: "b" });
    expect(planIntent(cv, request, [message])).toHaveProperty("error");
  });

  it("keeps contact fields out of the index and routes generated wording to paid Refine", () => {
    const cv = fixture();
    expect(intentIndex(cv, message)).not.toContain(cv.basics.email);
    const result = planIntent(cv, { ...request, operations: [{ section: "experience", name: "Mastercard", position: 2, action: "rewrite" }] }, ["Shorten the second Mastercard bullet"]);
    expect(result).toMatchObject({ plan: { paid: 1, steps: [{ plan: { request: { mode: "polish", evidence: cv.experience[0].highlights[1] } } }] } });
  });

  it("rejects dropping qualifications, changing units or inventing facts during polishing", () => {
    const input = { mode: "polish", evidence: "We targeted 32% and measured 12% over 50 executions.", instruction: "Shorten" } as const;
    const check = (value: string) => scopedRewriteValue(input, JSON.stringify({ value }));
    expect(check("Targeted 32% and measured 12% over 50 executions.")).toBeTruthy();
    expect(check("Measured 32% and 12% over 50 executions.")).toBeNull();
    expect(check("Targeted 32% and measured 12% over 50 ms.")).toBeNull();
    expect(check("Targeted 32% and measured 15% over 50 executions.")).toBeNull();
  });
});
