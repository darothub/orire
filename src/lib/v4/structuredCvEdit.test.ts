import { describe, expect, it } from "vitest";
import { blankCV } from "@/lib/cv/schema";
import { applyCvEdit, isCvEdit } from "./structuredCvEdit";

function fixture() {
  const data = blankCV();
  data.basics.summary = "Original summary";
  data.experience = [{ id: "exp-1", company: "Mastercard", role: "Engineer", highlights: ["First achievement", "Second achievement"] }];
  data.projects = [{ id: "prj-1", name: "Orire", highlights: ["Project one", "Project two"] }];
  data.skills = [{ id: "skl-1", category: "Backend", items: ["Java", "Kotlin"] }];
  return { data, template: "aurora" };
}
describe("structured CV edit boundary", () => {
  it("replaces only the requested experience bullet", () => {
    const current = fixture();
    const result = applyCvEdit(current, { kind: "list-item", section: "experience", entryId: "exp-1", list: "highlights", action: "replace", index: 1, expectedValue: "Second achievement", value: "Improved second achievement" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.content.data.experience[0].highlights).toEqual(["First achievement", "Improved second achievement"]);
    expect(result.content.data.projects).toEqual(current.data.projects);
    expect(current.data.experience[0].highlights[1]).toBe("Second achievement");
  });
  it("appends without replacing existing bullets or skills", () => {
    const current = fixture();
    const bullet = applyCvEdit(current, { kind: "list-item", section: "projects", entryId: "prj-1", list: "highlights", action: "append", value: "New project achievement" });
    expect(bullet.ok && bullet.content.data.projects[0].highlights).toEqual(["Project one", "Project two", "New project achievement"]);
    const skill = applyCvEdit(current, { kind: "list-item", section: "skills", entryId: "skl-1", list: "items", action: "append", value: "Kubernetes" });
    expect(skill.ok && skill.content.data.skills[0].items).toEqual(["Java", "Kotlin", "Kubernetes"]);
  });
  it("edits a summary without touching the rest of the CV", () => {
    const current = fixture();
    const result = applyCvEdit(current, { kind: "set-field", section: "basics", field: "summary", expectedValue: "Original summary", value: "Concise summary" });
    expect(result.ok && result.content.data.basics.summary).toBe("Concise summary");
    expect(result.ok && result.content.data.experience).toEqual(current.data.experience);
  });
  it("rejects stale indexes, missing entries, malformed and broad edits", () => {
    const current = fixture();
    expect(applyCvEdit(current, { kind: "list-item", section: "experience", entryId: "exp-1", list: "highlights", action: "replace", index: 1, expectedValue: "Wrong bullet", value: "Bad" })).toEqual({ ok: false, reason: "conflict" });
    expect(applyCvEdit(current, { kind: "list-item", section: "experience", entryId: "missing", list: "highlights", action: "append", value: "Bad" })).toEqual({ ok: false, reason: "not-found" });
    expect(isCvEdit({ kind: "set-field", section: "experience", entryId: "exp-1", field: "highlights", expectedValue: "", value: "Overwrite" })).toBe(false);
    expect(isCvEdit({ kind: "list-item", section: "skills", entryId: "skl-1", list: "items", action: "append", value: "Go", extra: true })).toBe(false);
  });
  it("detects no-op edits and guards unrelated fields", () => {
    const current = fixture();
    expect(applyCvEdit(current, { kind: "set-field", section: "education", entryId: "missing", field: "degree", expectedValue: "", value: "MSc" })).toEqual({ ok: false, reason: "not-found" });
    expect(applyCvEdit(current, { kind: "set-field", section: "basics", field: "summary", expectedValue: "Original summary", value: "Original summary" })).toEqual({ ok: false, reason: "no-change" });
  });
});

describe("Batch 2 summary and experience operations", () => {
  it("updates a single experience role field and preserves its bullets", () => {
    const current = fixture();
    const result = applyCvEdit(current, { kind: "set-field", section: "experience", entryId: "exp-1",
      field: "role", expectedValue: "Engineer", value: "Senior Engineer" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.content.data.experience[0].role).toBe("Senior Engineer");
    expect(result.content.data.experience[0].highlights).toEqual(current.data.experience[0].highlights);
    expect(result.content.data.basics).toEqual(current.data.basics);
  });
  it("rejects stale summary edits after an earlier proposal is applied", () => {
    const current = fixture();
    const first = applyCvEdit(current, { kind: "set-field", section: "basics", field: "summary",
      expectedValue: "Original summary", value: "Updated summary" });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(applyCvEdit(first.content, { kind: "set-field", section: "basics", field: "summary",
      expectedValue: "Original summary", value: "Conflicting summary" })).toEqual({ ok: false, reason: "conflict" });
  });
  it("rejects a shifted bullet after another bullet was removed", () => {
    const current = fixture();
    const removed = applyCvEdit(current, { kind: "list-item", section: "experience", entryId: "exp-1",
      list: "highlights", action: "remove", index: 0, expectedValue: "First achievement" });
    expect(removed.ok).toBe(true);
    if (!removed.ok) return;
    expect(applyCvEdit(removed.content, { kind: "list-item", section: "experience", entryId: "exp-1",
      list: "highlights", action: "replace", index: 1, expectedValue: "Second achievement", value: "Bad target" }))
      .toEqual({ ok: false, reason: "conflict" });
  });
});

describe("Batch 3 remaining sections", () => {
  it("updates education and certification independently", () => {
    const current = fixture();
    current.data.education = [{ id: "edu-1", institution: "University", degree: "BSc" }];
    current.data.certifications = [{ id: "cert-1", name: "Cloud Practitioner", issuer: "AWS" }];
    const education = applyCvEdit(current, { kind: "set-field", section: "education",
      entryId: "edu-1", field: "degree", expectedValue: "BSc", value: "MSc" });
    expect(education.ok && education.content.data.education[0].degree).toBe("MSc");
    expect(education.ok && education.content.data.certifications).toEqual(current.data.certifications);
    const certification = applyCvEdit(current, { kind: "set-field", section: "certifications",
      entryId: "cert-1", field: "issuer", expectedValue: "AWS", value: "Amazon Web Services" });
    expect(certification.ok && certification.content.data.certifications[0].issuer).toBe("Amazon Web Services");
  });
  it("edits only the chosen contact link", () => {
    const current = fixture();
    current.data.basics.links = [{ id: "link-1", label: "GitHub", url: "https://github.com/old" },
      { id: "link-2", label: "Portfolio", url: "https://example.com" }];
    const result = applyCvEdit(current, { kind: "set-link", entryId: "link-1", field: "url",
      expectedValue: "https://github.com/old", value: "https://github.com/new" });
    expect(result.ok && result.content.data.basics.links[0].url).toBe("https://github.com/new");
    expect(result.ok && result.content.data.basics.links[1]).toEqual(current.data.basics.links[1]);
  });
  it("moves only a selected project bullet", () => {
    const current = fixture();
    const result = applyCvEdit(current, { kind: "list-item", section: "projects",
      entryId: "prj-1", list: "highlights", action: "move", index: 1, toIndex: 0,
      expectedValue: "Project two" });
    expect(result.ok && result.content.data.projects[0].highlights).toEqual(["Project two", "Project one"]);
    expect(result.ok && result.content.data.experience).toEqual(current.data.experience);
  });
  it("removes a precisely matched skill group and rejects stale entry snapshots", () => {
    const current = fixture();
    const expectedEntry = structuredClone(current.data.skills[0]);
    const result = applyCvEdit(current, { kind: "remove-entry", section: "skills",
      entryId: "skl-1", expectedEntry });
    expect(result.ok && result.content.data.skills).toEqual([]);
    expect(result.ok && result.content.data.projects).toEqual(current.data.projects);
    expect(applyCvEdit(current, { kind: "remove-entry", section: "skills",
      entryId: "skl-1", expectedEntry: { ...expectedEntry, category: "Other" } }))
      .toEqual({ ok: false, reason: "conflict" });
  });
});
