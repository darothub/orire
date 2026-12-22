import { describe, expect, it } from "vitest";
import { blankCV } from "@/lib/cv/schema";
import { explicitCvEdit, resolveBulletScope, focusedBulletInput, bulletRewriteEdit, previewScopedEdit } from "./scopedRefine";
import { isCvEdit, applyCvEdit } from "./structuredCvEdit";
import { classify } from "./copilotTask";
import { detectPaste } from "./copilotPaste";
import { resolveEvidenceEdit } from "./evidenceScopedEdit";

function fixture() {
  const cv = blankCV();
  cv.experience = [
    { id: "e1", company: "Mastercard", role: "Engineer", highlights: ["Built reports for customers using SQL.", "Developed payment services using Java."] },
    { id: "e2", company: "Acme", role: "Engineer", highlights: ["Delivered mobile software."] },
  ];
  cv.projects = [{ id: "p1", name: "Orire", highlights: ["Built a CV editor.", "Improved search quality."] }];
  cv.education = [{ id: "ed1", institution: "University", degree: "BSc" }];
  cv.skills = [{ id: "s1", category: "Backend", items: ["Java", "SQL"] }];
  cv.certifications = [{ id: "c1", name: "Cloud Practitioner", issuer: "AWS" }];
  return cv;
}

describe("single-item Refine", () => {
  it.each(["Improve the second bullet at Mastercard", "Improve Mastercard bullet 2", 'Improve this bulletin: Developed payment services using Java.', 'Rewrite the bullet "Developed payment services using Java."'])("targets %s without guessing", text => {
    const cv = fixture();
    expect(classify(text)).toBe("refine");
    const scope = resolveBulletScope(cv, text);
    expect(scope).toMatchObject({ kind: "bullet", target: { section: "experience", entryId: "e1", index: 1, expectedValue: cv.experience[0].highlights[1] } });
  });

  it.each(["Improve this bullet", "Improve bullet 2", "Improve bullet 99 at Mastercard", "Improve the first bullet at UnknownCorp", "Improve the first and second bullet at Mastercard", "Add a new bullet under Mastercard"])("clarifies %s", text => {
    expect(resolveBulletScope(fixture(), text)).toEqual({ kind: "clarify" });
  });

  it("isolates model input, then reconstructs only the requested item even if the model changes unrelated fields", () => {
    const cv = fixture();
    const scope = resolveBulletScope(cv, "Improve Mastercard bullet 2");
    if (scope.kind !== "bullet") throw Error("No target");
    const input = focusedBulletInput(cv, scope.target);
    expect(input.experience[0].highlights).toEqual([cv.experience[0].highlights[1]]);
    const wording = "Developed Java payment services.";
    const edit = bulletRewriteEdit(scope.target, { experience: [{ ref: 0, highlights: [wording] }, { ref: 1, highlights: ["Invented role"] }], summary: "Changed" });
    if (!edit) throw Error("No edit");
    const expected = structuredClone(cv);
    expected.experience[0].highlights[1] = wording;
    expect(previewScopedEdit(cv, edit)).toEqual(expected);
    expect(cv.experience[0].highlights).toHaveLength(2);
    expect(bulletRewriteEdit(scope.target, { experience: [{ ref: 0, highlights: [wording, "Extra"] }] })).toBeNull();
    expect(bulletRewriteEdit(scope.target, { experience: [{ ref: 0, highlights: ["Led 50 engineers."] }] })).toBeNull();
    expect(bulletRewriteEdit(scope.target, { experience: [{ ref: 1, highlights: [wording] }] })).toBeNull();
    expect(previewScopedEdit(expected, edit)).toBeNull();
  });

  it("rejects duplicated text unless an entry identifies a unique bullet", () => {
    const cv = fixture();
    cv.projects[0].highlights.push(cv.experience[0].highlights[1]);
    expect(resolveBulletScope(cv, 'Improve the bullet "Developed payment services using Java."')).toEqual({ kind: "clarify" });
    expect(resolveBulletScope(cv, 'Improve the bullet at Mastercard: Developed payment services using Java.')).toMatchObject({kind:"bullet", target:{entryId:"e1"}});
  });

  it("keeps a follow-up within its original target and supports project bullets", () => {
    expect(resolveBulletScope(fixture(), "Make it shorter", "Improve the second bullet at Mastercard")).toMatchObject({ kind: "bullet", target: { entryId: "e1", index: 1 } });
    expect(resolveBulletScope(fixture(), "Improve Orire bullet 2")).toMatchObject({ kind: "bullet", target: { section: "projects", entryId: "p1", index: 1 } });
  });
});

describe("explicit user-authored CV edits", () => {
  it.each([
    ["Add bullet to Mastercard: Delivered new services.", (cv: ReturnType<typeof fixture>) => cv.experience[0].highlights.push("Delivered new services.")],
    ["Add bullet to Orire: Improved accessibility.", (cv: ReturnType<typeof fixture>) => cv.projects[0].highlights.push("Improved accessibility.")],
    ["Add skill to Backend: Kotlin", (cv: ReturnType<typeof fixture>) => cv.skills[0].items.push("Kotlin")],
    ["Set education University degree to MSc", (cv: ReturnType<typeof fixture>) => { cv.education[0].degree = "MSc"; }],
    ["Set certification Cloud Practitioner issuer to Amazon Web Services", (cv: ReturnType<typeof fixture>) => { cv.certifications[0].issuer = "Amazon Web Services"; }],
    ["Set project Orire role to Founder", (cv: ReturnType<typeof fixture>) => { cv.projects[0].role = "Founder"; }],
  ] as const)("only changes the requested content: %s", (text, update) => {
    const cv = fixture();
    expect(classify(text)).toBe("refine");
    const parsed = explicitCvEdit(cv, text);
    if (parsed.kind !== "edit") throw Error("No edit");
    const expected = structuredClone(cv);
    update(expected);
    expect(previewScopedEdit(cv, parsed.edit)).toEqual(expected);
  });

  it("swaps the user's quoted words in one bullet without a model", () => {
    const cv = fixture();
    const old = "replacing sequential cryptographic operations with concurrent processing, achieving 225 ms across 50 benchmark executions";
    const bulletText = "Engineered payment authorization workflows by " + old + ".";
    cv.experience[0].highlights.push(bulletText);
    const request = `The bulletin 3 below under Mastercard should be edited to include "Reduced API latency by 32% for purchase intent creation." instead of "${old}" ${bulletText}`;
    expect(classify(request)).toBe("refine");
    expect(detectPaste(request)).toBeNull();
    expect(resolveEvidenceEdit(cv, request)).toEqual({ kind: "none" });
    const parsed = explicitCvEdit(cv, request);
    if (parsed.kind !== "edit") throw Error("No edit");
    expect(previewScopedEdit(cv, parsed.edit)?.experience[0].highlights[2])
      .toBe("Engineered payment authorization workflows and reduced API latency by 32% for purchase intent creation.");
    expect(explicitCvEdit(cv, 'Replace "Java" with "Kotlin" at Mastercard')).toMatchObject({ edit: { value: "Developed payment services using Kotlin." } });
    expect(explicitCvEdit(cv, 'Replace "Rust" with "Go" at Mastercard')).toMatchObject({ kind: "clarify" });
  });

  it("does not accept duplicate skills, missing names or ambiguous employers", () => {
    const cv = fixture();
    expect(explicitCvEdit(cv, "Add skill to Backend: SQL")).toEqual({ kind: "clarify" });
    expect(explicitCvEdit(cv, "Add bullet to Unknown: New statement")).toEqual({ kind: "clarify" });
    cv.experience.push({ ...cv.experience[0], id: "e3" });
    expect(explicitCvEdit(cv, "Add bullet to Mastercard: New statement")).toEqual({ kind: "clarify" });
  });

  it("rejects malformed or prototype-based operations and accepts key-reordered expected entries", () => {
    expect(isCvEdit({ kind: "set-field", section: "constructor", field: "name", value: "bad", expectedValue: "" })).toBe(false);
    expect(isCvEdit({ kind: "set-link", field: ["url"], entryId: "l", expectedValue: "", value: "bad" })).toBe(false);
    const cv = fixture();
    const result = applyCvEdit({ data: cv, template: "aurora" }, {
      kind: "remove-entry", section: "skills", entryId: "s1", expectedEntry: { items: ["Java", "SQL"], id: "s1", category: "Backend" },
    });
    expect(result.ok && result.content.data.skills).toEqual([]);
  });
});
