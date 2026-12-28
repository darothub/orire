import { describe, expect, it } from "vitest";
import { sampleCV } from "@/lib/cv/sample";
import type { CVData } from "@/lib/cv/schema";
import { applyReviewed } from "@/lib/ai/cvDiff";
import { sectionChoicePrompt, sectionChoices, validSectionChoice } from "@/lib/ai/sectionChoice";
import { BULLET_COMPARISON } from "../../../e2e/bulletComparison";
import { planSectionRewrite, sectionChoiceRequest, sectionMode, sectionResult, type SectionPlan } from "./sectionRewrite";

const job = (id: string, company: string, role: string, highlights: string[]) => ({ id, company, role, highlights });
const cvWith = (...experience: CVData["experience"]): CVData => ({ ...structuredClone(sampleCV), experience });
const planOf = (cv: CVData, text: string): SectionPlan => {
  const result = planSectionRewrite(cv, text);
  if (!result || !("plan" in result)) throw new Error(JSON.stringify(result));
  return result.plan;
};
const question = (cv: CVData, text: string) => {
  const result = planSectionRewrite(cv, text);
  return result && "question" in result ? result.question : null;
};
const three = cvWith(
  job("a", "Northwind", "Staff Software Engineer", ["Led API design reviews."]),
  job("b", "Northwind", "Senior Software Engineer", ["Built payment services."]),
  job("c", "Northwind", "Senior Java Software Engineer", ["Tuned Java services."]),
  job("d", "Fabrikam", "Engineer", ["Wrote Android apps."]),
);

describe("section rewrite planning", () => {
  it("covers all 13 bullets of the reported request, each under its own role", () => {
    const plan = planOf(three, BULLET_COMPARISON);
    expect(plan.mode).toBe("choose");
    expect(plan.groups.map(g => [g.index, g.offered.length])).toEqual([[0, 5], [1, 4], [2, 4]]);
    expect(validSectionChoice(sectionChoiceRequest(plan))).toBe(true);
  });
  it("pools every heading into the only role at that employer and says so", () => {
    const plan = planOf(cvWith(job("a", "Northwind (via Contoso)", "Backend Engineer", ["Built services."])), BULLET_COMPARISON);
    expect(plan.groups).toHaveLength(1);
    expect(plan.groups[0].offered).toHaveLength(13);
    expect(plan.note).toContain("Backend Engineer");
  });
  it("asks rather than guessing the employer or role", () => {
    expect(question(cvWith(job("d", "Fabrikam", "Engineer", ["Wrote Android apps."])), BULLET_COMPARISON)).toContain("Which employer");
    const two = cvWith(three.experience[0], three.experience[1]);
    expect(question(two, BULLET_COMPARISON)).toContain("Senior Java Software Engineer");
    expect(question(two, "Compare the bullets at Northwind with these and pick the best\nCut latency by 30%.\nBuilt a gateway.")).toContain("Which role");
  });
  it("replaces or adds pasted bullets exactly, without a model", () => {
    const body = "\n- Cut latency by 30%.\n- Built a gateway.\n- Led API design reviews.";
    const replace = sectionResult(planOf(three, "Replace the bullets under Northwind with the ones below\nStaff Software Engineer" + body));
    expect(replace.after.experience[0].highlights).toEqual(["Cut latency by 30%.", "Built a gateway.", "Led API design reviews."]);
    const add = sectionResult(planOf(three, "Add these bullets to Northwind\nStaff Software Engineer" + body));
    expect(add.after.experience[0].highlights).toEqual(["Led API design reviews.", "Cut latency by 30%.", "Built a gateway."]);
    expect(add.changes).toHaveLength(1);
  });
  it.each([
    "Review my CV",
    "Improve the bullets under Northwind\nLed API design reviews.\nBuilt payment services.",
    "I want to change the bulletin on Northwind experience to include \"32%\"\n\nReduced latency.",
    "Compare my bullets with this job\nWe are hiring an engineer.\nYou will build services.",
  ])("leaves other requests to the existing routes: %s", text => expect(sectionMode(text)).toBeNull());
});

describe("section rewrite choices", () => {
  const ask = (cv: CVData, pick?: Parameters<typeof planSectionRewrite>[2]) => {
    const r = planSectionRewrite(cv, BULLET_COMPARISON, pick);
    if (!r) throw new Error("not a section rewrite");
    return r;
  };
  it("continues the same request after the user picks a role or an employer", () => {
    const two = cvWith(three.experience[0], three.experience[1]);
    const role = ask(two);
    if (!("question" in role)) throw new Error("expected a question");
    expect(role.choices?.map(c => c.label)).toEqual(["Staff Software Engineer, Northwind", "Senior Software Engineer, Northwind"]);
    expect(ask(two, role.choices![1].pick)).toMatchObject({ plan: { groups: [{ index: 0 }, { index: 1 }] } });
    const elsewhere = cvWith(three.experience[3]);
    const employer = ask(elsewhere);
    if (!("question" in employer)) throw new Error("expected a question");
    expect(ask(elsewhere, employer.choices![0].pick)).toHaveProperty("plan");
  });
});

describe("section choice", () => {
  const plan = planOf(three, BULLET_COMPARISON);
  const request = sectionChoiceRequest(plan);
  const answer = (...keeps: unknown[][]) => JSON.stringify({ groups: keeps.map(keep => ({ keep, reason: "Clear results." })) });

  it("keeps wording exact, in the chosen order, as one skippable change per role", () => {
    const choices = sectionChoices(request, answer(["n2", "c1"], ["n1"], ["n2", "n1"]))!;
    const { after, changes } = sectionResult(plan, choices);
    expect(after.experience[0].highlights).toEqual([plan.groups[0].offered[1], "Led API design reviews."]);
    expect(after.experience[3]).toEqual(three.experience[3]);
    expect(changes.map(c => c.id)).toEqual(["exp:0", "exp:1", "exp:2"]);
    expect(changes[0].why).toContain("Keeps 1 from your CV and 1 of your 5 new bullets.");
    const reviewed = applyReviewed(three, after, ["exp:1"]);
    expect(reviewed.experience[0].highlights).toEqual(after.experience[0].highlights);
    expect(reviewed.experience[1]).toEqual(three.experience[1]);
  });
  it("rejects invented, repeated, empty or missing selections as a whole", () => {
    for (const raw of ["", "no", answer(["n1"]), answer(["n9"], ["n1"], ["n1"]), answer(["n1", "n1"], ["n1"], ["n1"]),
      answer([], ["n1"], ["n1"]), answer(["A new claim"], ["n1"], ["n1"]), answer([1], ["n1"], ["n1"])]) {
      expect(sectionChoices(request, raw)).toBeNull();
    }
  });
  it("sends only the bullets, roles, request and job, and rejects anything else", () => {
    const prompt = sectionChoicePrompt(request);
    expect(prompt).not.toContain(three.basics.email);
    expect(prompt).not.toContain("Fabrikam");
    expect(validSectionChoice({ ...request, cv: three })).toBe(false);
    expect(validSectionChoice({ ...request, groups: [] })).toBe(false);
    expect(validSectionChoice({ ...request, groups: [{ role: "x", current: [], offered: ["one"] }] })).toBe(false);
  });
});
