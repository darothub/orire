import { describe, expect, it } from "vitest";
import { blankCV } from "@/lib/cv/schema";
import { scopedRewriteValue } from "@/lib/ai/scopedRewrite";
import { guidedChoice, guidedReply, planGuidedChoice, planMultiEdit, startGuidedEdit } from "./guidedCvEdit";
import { previewScopedEdit } from "./scopedRefine";
import { applyCvEdit, isCvEdit, packCvEdits, type AtomicCvEdit } from "./structuredCvEdit";
import { scopedEditPreviews, scopedOperationApplied } from "./scopedEditPreview";
import { selectedCvEdit, selectedDraft, type Proposals } from "./copilotEdits";
import { classify } from "./copilotTask";
import { detectPaste } from "./copilotPaste";

function fixture() {
  const cv = blankCV();
  cv.basics.summary = "Software engineer.";
  cv.experience = [
    { id: "e1", company: "Example", role: "Engineer", highlights: ["Built reports.", "Maintained systems."] },
    { id: "e2", company: "Example", role: "Lead", highlights: ["Managed projects."] },
  ];
  cv.projects = [{ id: "p", name: "Orire", highlights: ["Built a Java payment service.", "Built Java payment service.", "Reviewed security policies."] }];
  cv.education = [{ id: "edu", institution: "University", degree: "msc" }];
  cv.skills = [{ id: "s", category: "Backend", items: ["Java", "SQL"] }];
  return cv;
}

describe("guided structured editing", () => {
  it("plans numbered and chained instructions from one immutable snapshot", () => {
    const cv = fixture();
    const numbered = planMultiEdit(cv, "1. Set summary to Backend engineer\\n2. Add skill to Backend: Kotlin");
    expect(numbered.kind).toBe("ready");
    const chained = planMultiEdit(cv, "Set summary to Backend engineer and then add skill to Backend: Kotlin");
    expect(chained.kind).toBe("ready");
    expect(planMultiEdit(cv, "Set summary to A and then set summary to B").kind).toBe("invalid");
    expect(cv.basics.summary).toBe("Software engineer.");
  });
  it("reviews multiple cross-entry candidate pairs without deleting facts", () => {
    const cv = fixture();
    cv.experience[0].highlights = [
      "Optimized Kafka consumer batching and caching to reduce payment latency.",
      "Created dashboards and alerting for critical healthcare services.",
    ];
    cv.experience[1].highlights = [
      "Reduced payment latency by optimizing Kafka consumer batching and caching.",
      "Created dashboards and alerting for critical healthcare services.",
    ];
    const result = startGuidedEdit(cv, "Find similar achievements across entries");
    if (result.kind !== "guided" || result.state.phase !== "choose") throw Error("Expected review choices");
    expect(result.state.choices.length).toBeGreaterThanOrEqual(4);
    expect(cv.experience[1].highlights).toHaveLength(2);
  });

  it("accepts bounded conversational change lists while rejecting ambiguous or overlapping edits", () => {
    const cv = fixture();
    const planned = planMultiEdit(cv, "Make these changes: Set summary to Backend engineer; Add skill to Backend: Kotlin");
    expect(planned.kind).toBe("ready");
    expect(classify("Make these changes: Set summary to Backend engineer; Add skill to Backend: Kotlin")).toBe("refine");
    expect(planMultiEdit(cv, "Make these changes: Set summary to A; Set summary to B").kind).toBe("invalid");
    expect(planMultiEdit(cv, "Make these changes: Improve everything; Add skill to Backend: Kotlin").kind).toBe("invalid");
  });
  it("requires explicit selection for cross-entry duplicate suggestions", () => {
    const cv = fixture();
    cv.experience[0].highlights = ["Optimized Kafka consumer batching and caching to reduce payment latency."];
    cv.experience[1].highlights = ["Reduced payment latency by optimizing Kafka consumer batching and caching."];
    const start = startGuidedEdit(cv, "Find similar achievements across entries");
    if (start.kind !== "guided" || start.state.phase !== "choose") throw Error("Expected cross-entry choices");
    expect(start.state.choices).toHaveLength(2);
    expect(classify("Find similar achievements across entries")).toBe("refine");
    expect(cv.experience[0].highlights).toHaveLength(1);
    expect(cv.experience[1].highlights).toHaveLength(1);
  });

  it("binds an ambiguous employer to the selected ID before accepting evidence", () => {
    const cv = fixture();
    const start = startGuidedEdit(cv, "Draft bullet for Example");
    if (start.kind !== "guided" || start.state.phase !== "choose") throw Error("Expected choices");
    expect(start.state.choices).toHaveLength(2);
    expect(guidedChoice(start.state, "Example")).toBeNull();
    const choice = guidedChoice(start.state, "second");
    if (!choice) throw Error("Missing");
    const plan = planGuidedChoice(cv, choice, "I developed payment services using Java.");
    if (plan.kind !== "edit") throw Error("Expected evidence plan");
    const value = scopedRewriteValue(plan.request, JSON.stringify({ value: "Developed Java payment services." }));
    const edit = value && plan.makeEdit(value);
    if (!edit) throw Error("No grounded edit");
    const after = previewScopedEdit(cv, edit);
    expect(after).toEqual({ ...cv, experience: [cv.experience[0], { ...cv.experience[1], highlights: ["Managed projects.", "Developed Java payment services."] }] });
    expect(planGuidedChoice(cv, choice, "").kind).toBe("clarify");
    expect(cv.experience[1].highlights).toEqual(["Managed projects."]);
  });
  it("asks for evidence for a unique project, and chooses an exact bullet or field", () => {
    const cv = fixture();
    const draft = startGuidedEdit(cv, "Draft bullet for Orire");
    expect(draft.kind === "guided" && draft.state.phase).toBe("evidence");
    if (draft.kind !== "guided") throw Error("No guided flow");
    expect(guidedReply(draft.state, null, "I built an accessible editor.").kind).toBe("choice");
    expect(guidedReply(draft.state, null, "cancel").kind).toBe("cancel");
    expect(guidedReply(draft.state, null, "Not sure").kind).toBe("message");
    expect(guidedReply(draft.state, null, "Set summary to Something.").kind).toBe("new");
    const start = startGuidedEdit(cv, "Improve this bullet");
    if (start.kind !== "guided" || start.state.phase !== "choose") throw Error("Expected choices");
    const chosen = guidedChoice(start.state, "2");
    if (!chosen) throw Error("Missing");
    const plan = planGuidedChoice(cv, chosen);
    if (plan.kind !== "edit") throw Error("Expected wording");
    expect(plan.request).toEqual({ mode: "wording", evidence: "Maintained systems." });
    expect(plan.makeEdit("Maintained systems.")).toMatchObject({ entryId: "e1", index: 1 });
    const field = startGuidedEdit(cv, "Improve education");
    expect(field.kind === "guided" && field.state.phase).toBe("choose");
  });
  it("offers near-duplicate candidates but removes only a user-selected item", () => {
    const cv = fixture();
    const start = startGuidedEdit(cv, "Find similar bullets in Orire");
    if (start.kind !== "guided" || start.state.phase !== "choose") throw Error("Expected duplicates");
    expect(classify("Find similar bullets in Orire")).toBe("refine");
    expect(start.state.choices).toHaveLength(2);
    const choice = guidedChoice(start.state, "Keep 1");
    if (!choice || choice.target.type !== "remove") throw Error("Expected remove");
    const after = previewScopedEdit(cv, choice.target.edit);
    expect(after).toEqual({ ...cv, projects: [{ ...cv.projects[0], highlights: ["Built a Java payment service.", "Reviewed security policies."] }] });
    expect(cv.projects[0].highlights).toHaveLength(3);
  });
});

describe("grouped structured edits", () => {
  it("plans direct and AI changes, previews them, and applies only selected operations", () => {
    const cv = fixture();
    const request = "Edit list:\nSet summary to Payment engineer.\nAdd skill to Backend: Kotlin\nDraft bullet for Orire: I built an accessible editor.";
    expect(classify(request)).toBe("refine");
    expect(detectPaste(request)).toBeNull();
    const result = planMultiEdit(cv, request);
    if (result.kind !== "ready") throw Error(JSON.stringify(result));
    expect(result.plan.paid).toBe(1);
    const edits = result.plan.steps.map(step => "edit" in step ? step.edit : step.plan.makeEdit("Built an accessible editor."));
    if (!edits.every(e => e !== null)) throw Error("Missing operation");
    const edit = packCvEdits(edits);
    if (!edit) throw Error("Invalid batch");
    const after = previewScopedEdit(cv, edit);
    if (!after) throw Error("Missing preview");
    const previews = scopedEditPreviews(cv, after, edit);
    if (!previews) throw Error("Missing scoped previews");
    expect(previews.map(p => p.newText)).toEqual(["Payment engineer.", "Kotlin", "Built an accessible editor."]);
    const source: Proposals = { kind: "refine", before: cv, after, edit, skipped: new Set([2]), changes: previews.map((p, i) => ({ id: String(i), kind: "scoped", label: p.label, before: [p.oldText], after: [p.newText] })) };
    const selected = selectedCvEdit(source, "all");
    expect(selected).toEqual({ kind: "batch", edits: [edits[0], edits[2]] });
    expect(selectedCvEdit(source, [2])).toBeNull();
    const partial = selectedDraft(source, [1, 3]);
    if (!partial) throw Error("Missing selection");
    expect(partial).toEqual({ ...cv, basics: { ...cv.basics, summary: "Payment engineer." }, projects: [{ ...cv.projects[0], highlights: [...cv.projects[0].highlights, "Built an accessible editor."] }] });
    expect(edits.map(e => scopedOperationApplied(cv, partial, e))).toEqual([true, false, true]);
    expect(scopedEditPreviews(cv, { ...after, basics: { ...after.basics, title: "Not approved" } }, edit)).toBeNull();
  });
  it("rejects ambiguous targets, overlapping edits, and nested or stale batches atomically", () => {
    const cv = fixture();
    expect(planMultiEdit(cv, "Edit list:\nSet summary to A.\nSet summary to B.").kind).toBe("invalid");
    expect(planMultiEdit(cv, "Edit list:\nSet summary to A.\nDraft bullet for Example: I built a service.").kind).toBe("invalid");
    expect(planMultiEdit(cv, "Edit list:\nRemove bullet 1 from Orire\nReplace bullet 2 in Orire with Different words.").kind).toBe("invalid");
    const summary: AtomicCvEdit = { kind: "set-field", section: "basics", field: "summary", expectedValue: cv.basics.summary, value: "New summary." };
    const stale: AtomicCvEdit = { kind: "list-item", section: "projects", entryId: "p", list: "highlights", action: "replace", index: 1, expectedValue: "Wrong original", value: "Replacement" };
    const batch = { kind: "batch", edits: [summary, stale] };
    expect(isCvEdit(batch)).toBe(true);
    expect(isCvEdit({ kind: "batch", edits: [summary, batch] })).toBe(false);
    expect(isCvEdit({ kind: "batch", edits: [summary, summary] })).toBe(false);
    expect(applyCvEdit({ data: cv, template: "aurora" }, batch)).toEqual({ ok: false, reason: "conflict" });
    expect(cv.basics.summary).toBe("Software engineer.");
    expect(cv.projects[0].highlights).toHaveLength(3);
  });
});
