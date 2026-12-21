import { describe, expect, it } from "vitest";
import { blankCV } from "@/lib/cv/schema";
import { explicitCvEdit, previewScopedEdit } from "./scopedRefine";
import { scopedEditPreview, scopedRewriteApplied } from "./scopedEditPreview";
import { applyCvEdit, isCvEdit, type CvEdit } from "./structuredCvEdit";
import { classify } from "./copilotTask";

function fixture() {
  const cv = blankCV();
  cv.experience = [{ id: "e", company: "Example", role: "Engineer", highlights: ["First", "Second", "Third", "Second"] }];
  cv.education = [{ id: "ed", institution: "University", degree: "BSc" }];
  cv.projects = [{ id: "p", name: "Orire", highlights: ["Created editor", "Created editor"] }];
  cv.skills = [
    { id: "s1", category: "Backend", items: ["Java", "SQL", "Java"] },
    { id: "s2", category: "Tools", items: ["Git", "SQL"] },
    { id: "s3", category: "Other", items: ["Design"] },
  ];
  cv.certifications = [{ id: "c", name: "Cloud Practitioner", issuer: "AWS" }];
  return cv;
}
function parse(cv: ReturnType<typeof fixture>, text: string): CvEdit {
  expect(classify(text)).toBe("refine");
  const parsed = explicitCvEdit(cv, text);
  if (parsed.kind !== "edit") throw Error("No edit: " + text);
  return parsed.edit;
}
function apply(cv: ReturnType<typeof fixture>, edit: CvEdit) {
  const after = previewScopedEdit(cv, edit);
  if (!after) throw Error("No change");
  return after;
}
describe("item-level scoped previews", () => {
  it("shows only the changed bullet and retains applied state after append, but not undo", () => {
    const cv = fixture();
    const edit = parse(cv, "Replace bullet 2 at Example with Better second");
    const after = apply(cv, edit);
    expect(scopedEditPreview(cv, after, edit)).toEqual({ label: "Experience · Example · bullet 2", oldText: "Second", newText: "Better second" });
    expect(scopedRewriteApplied(cv, edit)).toBe(false);
    expect(scopedRewriteApplied(after, edit)).toBe(true);
    after.experience[0].highlights.push("New fact");
    expect(scopedRewriteApplied(after, edit)).toBe(true);
    expect(scopedEditPreview(cv, after, edit)).toBeNull(); // do not hide an unrelated mutation
  });
  it("shows only the added item, not the existing list", () => {
    const cv = fixture();
    const edit = parse(cv, "Add bullet to Example: Another");
    expect(scopedEditPreview(cv, apply(cv, edit), edit)).toEqual({ label: "Experience · Example · add bullet", oldText: "", newText: "Another" });
  });
  it("shows a single education field correction and only the removed entry", () => {
    const cv = fixture();
    const edit = parse(cv, "Set education University degree to MSc");
    expect(scopedEditPreview(cv, apply(cv, edit), edit)).toEqual({ label: "Education · University · Degree", oldText: "BSc", newText: "MSc" });
    const remove = parse(cv, "Remove education University");
    expect(scopedEditPreview(cv, apply(cv, remove), remove)).toEqual({
      label: "Remove Education · University", oldText: "Institution: University\nDegree: BSc", newText: "",
    });
  });
  it("shows positions for moves and the exact removed bullet", () => {
    const cv = fixture();
    const move = parse(cv, "Move bullet 2 to 1 in Example");
    expect(scopedEditPreview(cv, apply(cv, move), move)).toMatchObject({ oldText: "2. Second", newText: "1. Second" });
    const remove = parse(cv, "Remove bullet 3 from Example");
    expect(scopedEditPreview(cv, apply(cv, remove), remove)).toMatchObject({ oldText: "Third", newText: "" });
  });
});

describe("explicit entry lifecycle", () => {
  it.each([
    ["Add education: College | MSc", "education", { institution: "College", degree: "MSc" }],
    ["Create experience: NewCo | Engineer", "experience", { company: "NewCo", role: "Engineer", highlights: [] }],
    ["Add project: Portfolio | Creator", "projects", { name: "Portfolio", role: "Creator", highlights: [] }],
    ["Add skill group: Frameworks | Spring, React", "skills", { category: "Frameworks", items: ["Spring", "React"] }],
    ["Add certification: Security | Issuer", "certifications", { name: "Security", issuer: "Issuer" }],
    ["Add contact link: Portfolio | https://example.com", "links", { label: "Portfolio", url: "https://example.com" }],
  ] as const)("creates only the explicitly supplied entry: %s", (text, section, expected) => {
    const cv = fixture();
    const edit = parse(cv, text);
    if (edit.kind !== "create-entry") throw Error("No creation");
    const after = apply(cv, edit);
    expect(edit.entry).toMatchObject(expected);
    const reconstructed = structuredClone(cv);
    const values = section === "links" ? reconstructed.basics.links : reconstructed[section];
    (values as object[]).push(edit.entry);
    expect(after).toEqual(reconstructed);
    expect(scopedEditPreview(cv, after, edit)?.oldText).toBe("");
    expect(scopedEditPreview(cv, after, edit)?.newText).not.toContain(edit.entry.id);
    expect(previewScopedEdit(after, edit)).toBeNull();
  });
  it("blocks malformed create payloads and conflicting or missing data", () => {
    const cv = fixture();
    expect(explicitCvEdit(cv, "Add education: College")).toEqual({ kind: "clarify" });
    expect(explicitCvEdit(cv, "Add project: Orire | Role | Unrequested")).toEqual({ kind: "clarify" });
    expect(isCvEdit({ kind: "create-entry", section: "projects", entry: { id: "x", name: "X", highlights: ["A"], role: 9 } })).toBe(false);
    expect(isCvEdit({ kind: "create-entry", section: "education", entry: { id: "x", institution: "U", degree: "BSc", hacked: true } })).toBe(false);
    expect(previewScopedEdit(cv, { kind: "create-entry", section: "projects", entry: { id: "e", name: "X", highlights: [] } })).toBeNull();
  });
  it("removes precisely one entry with its full snapshot and preserves siblings", () => {
    const cv = fixture();
    const edit = parse(cv, "Remove project Orire");
    const after = apply(cv, edit);
    expect(after).toEqual({ ...cv, projects: [] });
    cv.projects[0].highlights.push("New fact");
    expect(previewScopedEdit(cv, edit)).toBeNull();
  });
  it("only removes exact duplicates within a named list and guards stale order", () => {
    const cv = fixture();
    const edit = parse(cv, "Deduplicate skills in Backend");
    const after = apply(cv, edit);
    expect(after.skills).toEqual([{ ...cv.skills[0], items: ["Java", "SQL"] }, ...cv.skills.slice(1)]);
    expect(after.experience).toEqual(cv.experience);
    expect(scopedEditPreview(cv, after, edit)).toMatchObject({ oldText: "Java\nSQL\nJava", newText: "Java\nSQL" });
    const stale = structuredClone(cv);
    stale.skills[0].items.reverse();
    stale.skills[0].items.push("Kotlin");
    expect(previewScopedEdit(stale, edit)).toBeNull();
  });
  it("merges two explicitly named groups without losing distinct skills or other groups", () => {
    const cv = fixture();
    const edit = parse(cv, "Merge skill group Tools into Backend");
    const after = apply(cv, edit);
    expect(after.skills).toEqual([{ ...cv.skills[0], items: ["Java", "SQL", "Git"] }, cv.skills[2]]);
    expect(after.experience).toEqual(cv.experience);
    const preview = scopedEditPreview(cv, after, edit);
    expect(preview?.oldText).toContain("Tools");
    expect(preview?.newText).toContain("Git");
    expect(preview?.newText).not.toContain("Design");
    expect(previewScopedEdit(cv, { ...edit, expectedTarget: { id: "s1", category: "Backend", items: ["Other"] } } as CvEdit)).toBeNull();
  });
  it("rejects ambiguous groups and out of range positions", () => {
    const cv = fixture();
    cv.skills.push({ id: "s4", category: "Tools", items: ["Other"] });
    expect(explicitCvEdit(cv, "Merge skill group Tools into Backend")).toEqual({ kind: "clarify" });
    expect(explicitCvEdit(cv, "Remove bullet 99 from Example")).toEqual({ kind: "clarify" });
    expect(explicitCvEdit(cv, "Move bullet 2 to 9 in Example")).toEqual({ kind: "clarify" });
    expect(applyCvEdit({ data: cv, template: "aurora" }, { kind: "deduplicate-list", section: "skills", entryId: "s1", list: "highlights", expectedValues: ["Java"] })).toEqual({ ok: false, reason: "invalid" });
  });
});
