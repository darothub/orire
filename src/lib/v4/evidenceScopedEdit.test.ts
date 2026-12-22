import { describe, expect, it } from "vitest";
import { blankCV } from "@/lib/cv/schema";
import { scopedRewriteValue, validScopedRewrite } from "@/lib/ai/scopedRewrite";
import { resolveEvidenceEdit } from "./evidenceScopedEdit";
import { previewScopedEdit } from "./scopedRefine";
import { scopedRewriteApplied } from "./scopedEditPreview";
import { classify } from "./copilotTask";
import { detectPaste } from "./copilotPaste";

function fixture() {
  const cv = blankCV();
  cv.experience = [{ id: "e", company: "Example", role: "Engineer", highlights: ["Built reports.", "Maintained systems."] }];
  cv.projects = [{ id: "p", name: "Orire", role: "lead developer", highlights: ["Created editor."] }];
  cv.education = [{ id: "edu", institution: "University", degree: "msc", details: "Studied distributed systems using Java." }];
  cv.certifications = [{ id: "c", name: "aws certified developer", issuer: "aws" }];
  cv.skills = [{ id: "s", category: "Backend", items: ["java", "SQL"] }, { id: "s2", category: "Other", items: ["HTML"] }];
  cv.basics.links = [{ id: "l", label: "portfolio", url: "https://example.com" }];
  return cv;
}
function apply(cv: ReturnType<typeof fixture>, instruction: string, value: string) {
  expect(classify(instruction)).toBe("refine");
  const p = resolveEvidenceEdit(cv, instruction);
  if (p.kind !== "edit") throw Error("No target: " + instruction);
  const validated = scopedRewriteValue(p.request, JSON.stringify({ value }));
  if (!validated) throw Error("Rejected rewrite");
  const edit = p.makeEdit(validated);
  if (!edit) throw Error("No edit");
  const after = previewScopedEdit(cv, edit);
  if (!after) throw Error("No change");
  expect(scopedRewriteApplied(after, edit)).toBe(true);
  expect(scopedRewriteApplied(cv, edit)).toBe(false);
  return after;
}
describe("evidence-grounded isolated edits", () => {
  it("requests named evidence before authorization, and doesn't interpret evidence as a job description", () => {
    const cv = fixture();
    for (const command of ["Draft bullet for Example", "Add a new bulletin to Example", "Draft bullet for Unknown: Built payment services.", "Improve education", "Format skill Java in Missing"]) {
      expect(resolveEvidenceEdit(cv, command).kind).toBe("clarify");
    }
    const command = "Draft bullet for Example: I built a job description review tool for our team.";
    expect(classify(command)).toBe("refine");
    expect(detectPaste(command)).toBeNull();
    cv.projects.push({ id: "duplicate", name: "Example", highlights: [] });
    expect(resolveEvidenceEdit(cv, command).kind).toBe("clarify");
  });
  it("appends only the user-supported achievement and preserves every existing record", () => {
    const cv = fixture();
    const after = apply(cv, "Draft bullet for Example: I developed payment services using Java.", "Developed Java payment services.");
    expect(after).toEqual({ ...cv, experience: [{ ...cv.experience[0], highlights: [...cv.experience[0].highlights, "Developed Java payment services."] }] });
    expect(resolveEvidenceEdit(after, "Draft bullet for Example: Developed Java payment services.").kind).toBe("clarify");
  });
  it("can propose a project achievement without rewriting project siblings", () => {
    const cv = fixture();
    const after = apply(cv, "Generate bullet for Orire: I built an accessible editor.", "Built an accessible editor.");
    expect(after).toEqual({ ...cv, projects: [{ ...cv.projects[0], highlights: ["Created editor.", "Built an accessible editor."] }] });
  });
  it("polishes education details but does not rename the qualification", () => {
    const cv = fixture();
    const after = apply(cv, "Improve education University details", "Studied Java distributed systems.");
    expect(after).toEqual({ ...cv, education: [{ ...cv.education[0], details: "Studied Java distributed systems." }] });
    expect(apply(cv, "Format education University degree", "MSc").education[0].degree).toBe("MSc");
  });
  it("formats only the chosen certification, project role, skill or link label", () => {
    const cv = fixture();
    expect(apply(cv, "Format certification aws certified developer name", "AWS Certified Developer")).toEqual({ ...cv, certifications: [{ ...cv.certifications[0], name: "AWS Certified Developer" }] });
    expect(apply(cv, "Format project Orire role", "Lead Developer")).toEqual({ ...cv, projects: [{ ...cv.projects[0], role: "Lead Developer" }] });
    expect(apply(cv, "Format skill Java in Backend", "Java")).toEqual({ ...cv, skills: [{ ...cv.skills[0], items: ["Java", "SQL"] }, cv.skills[1]] });
    expect(apply(cv, "Format contact link portfolio label", "Portfolio")).toEqual({ ...cv, basics: { ...cv.basics, links: [{ ...cv.basics.links[0], label: "Portfolio" }] } });
  });
  it("does not intercept existing numbered bullet rewrites or direct factual append", () => {
    const cv = fixture();
    expect(resolveEvidenceEdit(cv, "Improve project Orire bullet 1").kind).toBe("none");
    expect(resolveEvidenceEdit(cv, "Add bullet to Example: Built payment services.").kind).toBe("none");
  });
});
describe("single-evidence model boundary", () => {
  const evidence = { mode: "achievement", evidence: "I reduced build time by 30% using Java." } as const;
  it("rejects invented or dropped facts, quantities and extra output fields", () => {
    for (const value of ["Reduced build time by 50% using Java.", "Reduced build time by 30 using Java.", "Reduced build time using Java.", "Reduced build time by 30% using Kotlin.", "Reduced build time by 30% using Java and AWS."]) {
      expect(scopedRewriteValue(evidence, JSON.stringify({ value }))).toBeNull();
    }
    expect(scopedRewriteValue(evidence, JSON.stringify({ value: "Reduced build time by 30% using Java.", summary: "Changed CV" }))).toBeNull();
    expect(scopedRewriteValue(evidence, JSON.stringify({ value: "Reduced build time by 30% using Java." }))).toBe("Reduced build time by 30% using Java.");
  });
  it("rejects invented credentials and unsafe input shapes", () => {
    expect(scopedRewriteValue({ mode: "format", evidence: "aws certified developer" }, '{"value":"AWS Certified Solutions Architect"}')).toBeNull();
    expect(scopedRewriteValue({ mode: "format", evidence: "C++" }, '{"value":"C"}')).toBeNull();
    expect(scopedRewriteValue({ mode: "wording", evidence: "Never deployed Java services." }, '{"value":"Deployed Java services."}')).toBeNull();
    expect(validScopedRewrite({ mode: "wording", evidence: "x".repeat(1001) })).toBe(false);
    expect(validScopedRewrite({ mode: "format", evidence: "Java", jobDescription: "AWS" })).toBe(false);
  });
  it("adds user-confirmed facts to one existing bullet identified in the request", () => {
    const cv = fixture();
    const bullet = "Engineered payment authorization workflows with concurrent processing, achieving 225 ms across 50 runs.";
    cv.experience.push({ id: "m", company: "Mastercard", role: "Engineer", highlights: ["Led API reviews.", bullet] });
    const request = 'I want to change the bulletin on Mastercard experience to include "Reduced API latency by 32% for purchase creation and hashing"\n\n' + bullet;
    expect(detectPaste(request)).toBeNull();
    const merged = "Engineered payment authorization workflows with concurrent processing, reduced API latency by 32% for purchase creation and hashing, achieving 225 ms across 50 runs.";
    const after = apply(cv, request, merged);
    expect(after.experience[1].highlights).toEqual(["Led API reviews.", merged]);
    const p = resolveEvidenceEdit(cv, request);
    if (p.kind !== "edit") throw Error("No target");
    // No invented terms, dropped numbers, or ignored addition.
    for (const value of [merged.replace("hashing", "hashing at scale"), merged.replace(" across 50 runs", ""), bullet]) {
      expect(scopedRewriteValue(p.request, JSON.stringify({ value }))).toBeNull();
    }
    expect(resolveEvidenceEdit(cv, 'Change bullet 2 at Mastercard to include "Reduced API latency by 32%"').kind).toBe("edit");
    expect(resolveEvidenceEdit(cv, 'Change the bullet at Mastercard to include "Reduced API latency by 32%"').kind).toBe("clarify");
  });
});
