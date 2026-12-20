import { describe, expect, it } from "vitest";
import { guidancePrompt, validGuidance, wordCeiling } from "@/lib/ai/taskGuidance";
import { sampleCV } from "@/lib/cv/sample";
import type { CVData } from "@/lib/cv/schema";
import { classify, guidanceFor, missingDocument, refineScope, sameWorkingCv } from "./copilotTask";
import { feedbackRequest, questionRequest } from "./interview";

const cv = { experience: [{ company: "Mastercard" }, { company: "Acme Ltd" }], projects: [{ name: "Orire" }] } as unknown as CVData;

describe("Copilot instructions", () => {
  it.each([
    ["Rewrite my whole CV", "refine"],
    ["Review my CV, don't rewrite it", "review"],
    ["How can I rewrite my summary?", "default"],
    ["Conduct a senior Kotlin backend interview", "interview"],
    ["Write a cover letter", "cover"],
    ["Simulate my fit", "simulate"],
    ["Help me prepare for my next application", "default"],
  ])("routes %s", (text, intent) => expect(classify(text)).toBe(intent));

  it.each([
    ["Only improve my professional summary. Do not modify my work experience.", ["summary"]],
    ["Only rewrite my summary to highlight my Mastercard experience and skills", ["summary"]],
    ["Only UnknownCorp experience", []],
    ["Only my Mastercard experience", ["exp:0"]],
    ["Only my Acme experience", ["exp:1"]],
    ["Only my UnknownCorp experience", []],
    ["Only education", []],
    ["Only my Orire project", ["prj:0"]],
  ] as const)("limits proposals for %s", (instruction, ids) => {
    expect(refineScope(cv, { instruction })).toEqual(new Set(ids));
  });

  it("supports exclusions and keeps the previous scope for a revision", () => {
    expect(refineScope(cv, { instruction: "Rewrite my whole CV" })).toBeUndefined();
    expect(refineScope(cv, { instruction: "Don't edit experience" })).toEqual(new Set(["summary", "title", "skills", "prj:0"]));
    expect(refineScope(cv, { instruction: "Make it shorter", previousInstruction: "Summary only" })).toEqual(new Set(["summary"]));
  });

  it("uses previous output only for the same task and supports starting over", () => {
    const last = { intent: "cover" as const, instruction: "Keep it formal", result: "First draft", cv: "", description: "" };
    expect(guidanceFor("simulate", "Simulate my fit")).toBeUndefined();
    expect(classify("Make it shorter", last.intent)).toBe("cover");
    expect(guidanceFor("cover", "Make it shorter", last)?.previousResult).toBe(last.result);
    expect(guidanceFor("review", "Find gaps", last)).toEqual({ instruction: "Find gaps" });
    expect(guidanceFor("cover", "Start over", last)).toEqual({ instruction: "Start over" });
  });

  it("validates preferences and distinguishes strict and inclusive word limits", () => {
    expect(validGuidance({ instruction: "x".repeat(1001) })).toBe(false);
    expect(validGuidance({ instruction: "brief", facts: [] })).toBe(false);
    expect(guidancePrompt()).toBe("");
    expect(wordCeiling("Under 150 words")).toBe(149);
    expect(wordCeiling("At most 150 words")).toBe(150);
  });

  it("retains the interview brief for feedback", () => {
    const ctx = { description: "Backend", cv: "", guidance: { instruction: "Senior Kotlin" } };
    expect(questionRequest(ctx, 1).guidance).toEqual(ctx.guidance);
    expect(feedbackRequest(ctx, 1, "Question", "Answer").guidance).toEqual(ctx.guidance);
  });
});

describe("Copilot document requirements", () => {
  it.each(["default", "interview"] as const)("allows %s with no documents", intent => {
    expect(missingDocument(intent, false, false)).toBeNull();
  });
  it.each(["review", "refine"] as const)("allows %s with the CV alone", intent => {
    expect(missingDocument(intent, false, false)).toBe("cv");
    expect(missingDocument(intent, false, true)).toBe("cv");
    expect(missingDocument(intent, true, false)).toBeNull();
    expect(missingDocument(intent, true, true)).toBeNull();
  });
  it.each(["simulate", "match", "cover"] as const)("collects both documents for %s", intent => {
    expect(missingDocument(intent, false, false)).toBe("cv");
    expect(missingDocument(intent, false, true)).toBe("cv");
    expect(missingDocument(intent, true, false)).toBe("job");
    expect(missingDocument(intent, true, true)).toBeNull();
  });
  it("uses general mode on both interview turns without a JD", () => {
    const ctx = { description: "", cv: "CV only" };
    expect(questionRequest(ctx, 0)).toMatchObject({ general: true, cv: "CV only" });
    expect(feedbackRequest(ctx, 0, "Question", "Answer")).toMatchObject({ general: true, cv: "CV only" });
  });
});

it("requires a Studio replacement decision for changes outside name, summary and job count", () => {
  const draft: CVData = structuredClone(sampleCV);
  expect(sameWorkingCv(sampleCV, draft)).toBe(true);
  draft.skills[0].items.push("New skill");
  expect(sameWorkingCv(sampleCV, draft)).toBe(false);
  const updated: CVData = structuredClone(sampleCV);
  updated.experience[0].highlights.push("New evidence");
  expect(sameWorkingCv(sampleCV, updated)).toBe(false);
});
