import { describe, expect, it } from "vitest";
import { emptyCertification, emptyEducation, emptyExperience, emptyProject, emptySkillGroup, type CVData } from "@/lib/cv/schema";
import { sampleCV } from "@/lib/cv/sample";
import { BUILDER_STEPS, builderIssues, builderStep, dropEmptyEntries, newBuilderCv, newSkills, stepStatuses } from "./cvBuilder";

const cvWith = (patch: Partial<CVData>): CVData => ({ ...newBuilderCv(), ...patch });

describe("builder steps", () => {
  it("covers contact, every CV section and review once", () => {
    expect(BUILDER_STEPS.map((s) => s.key).sort()).toEqual(["certifications", "contact", "education", "experience", "projects", "review", "skills", "summary"]);
  });
  it("reads a step from the URL and ignores anything else", () => {
    expect(builderStep("skills")?.key).toBe("skills");
    expect(builderStep("nope")).toBeNull();
    expect(builderStep(null)).toBeNull();
  });
});

describe("dropEmptyEntries", () => {
  it("removes untouched entries and blank bullets", () => {
    const out = dropEmptyEntries(cvWith({
      experience: [emptyExperience(), { ...emptyExperience(), role: "Designer", highlights: ["Shipped it", " "] }],
      education: [emptyEducation()], projects: [emptyProject()], certifications: [emptyCertification()], skills: [emptySkillGroup()],
    }));
    expect(out.experience).toHaveLength(1);
    expect(out.experience[0].highlights).toEqual(["Shipped it"]);
    expect([out.education, out.projects, out.certifications, out.skills]).toEqual([[], [], [], []]);
  });
  it("never drops a partly filled entry, whichever field was typed in", () => {
    const out = dropEmptyEntries(cvWith({
      experience: [{ ...emptyExperience(), highlights: ["Only a bullet"] }],
      education: [{ ...emptyEducation(), field: "Physics" }],
      projects: [{ ...emptyProject(), url: "example.com" }],
      certifications: [{ ...emptyCertification(), issuer: "AWS" }],
    }));
    expect([out.experience, out.education, out.projects, out.certifications].map((l) => l.length)).toEqual([1, 1, 1, 1]);
  });
  it("returns the same object when there is nothing to drop", () => {
    expect(dropEmptyEntries(sampleCV)).toBe(sampleCV);
    const fresh = newBuilderCv();
    expect(dropEmptyEntries(fresh)).toBe(fresh);
  });
});

describe("builderIssues", () => {
  it("asks an empty CV for the essentials", () => {
    const fixes = builderIssues(newBuilderCv()).filter((i) => i.level === "fix").map((i) => i.step);
    expect(fixes).toEqual(["contact", "contact", "experience"]);
  });
  it("points at the exact entry and field", () => {
    const role = { ...emptyExperience(), role: "Designer" };
    const issue = builderIssues(cvWith({ experience: [role] })).find((i) => i.message.includes("company"));
    expect(issue).toMatchObject({ step: "experience", entryId: role.id, focus: `cvb-${role.id}-company`, level: "fix" });
  });
  it("flags an incomplete email but accepts a real one", () => {
    const email = (value: string) => builderIssues(cvWith({ basics: { ...newBuilderCv().basics, email: value } })).filter((i) => i.focus === "cvb-contact-email");
    expect(email("lola@")).toHaveLength(1);
    expect(email("lola@example.com")).toHaveLength(0);
  });
  it("warns when a filled section is hidden, so it is not silently left off", () => {
    const cv = { ...sampleCV, order: sampleCV.order.filter((k) => k !== "education") };
    expect(builderIssues(cv).some((i) => i.step === "education" && i.message.includes("hidden"))).toBe(true);
  });
  it("has nothing to fix on a complete CV", () => {
    expect(builderIssues(sampleCV).filter((i) => i.level === "fix")).toEqual([]);
  });
});

describe("stepStatuses", () => {
  it("does not mark untouched steps as problems", () => {
    expect(new Set(Object.values(stepStatuses(newBuilderCv())))).toEqual(new Set(["empty"]));
  });
  it("separates finished steps from ones that need attention", () => {
    const cv = cvWith({ experience: [{ ...emptyExperience(), role: "Designer" }], skills: [{ ...emptySkillGroup(), items: ["Figma"] }] });
    expect(stepStatuses(cv)).toMatchObject({ experience: "fix", skills: "done", education: "empty" });
  });
});

describe("newSkills", () => {
  it("splits a pasted list and skips blanks and repeats", () => {
    expect(newSkills("Kotlin, java;  SQL\nkotlin,,", ["Java"])).toEqual(["Kotlin", "SQL"]);
  });
});
