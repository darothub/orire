import { describe, expect, it } from "vitest";
import { blankCV } from "@/lib/cv/schema";
import { patchCvField, writeCvField, readCvField, parseCvField, cvFieldChoices, cvFieldForEvidence, exactCvFieldForEvidence } from "./versionPatch";

describe("OCC structured CV version patch", () => {
  const cv = blankCV();
  cv.basics.summary = "Built backend payments and authentication services for clients.";
  cv.experience[0].id = "exp-1";
  cv.experience[0].highlights = ["Delivered Kafka-based authentication workflows for clients."];
  it("replaces exactly one field without mutating the source CV", () => {
    const next = patchCvField(cv, { kind: "experience", itemId: "exp-1", index: 0 },
      cv.experience[0].highlights[0], "Delivered Kafka-based authentication workflows for payment clients.");
    expect(next?.experience[0].highlights[0]).toContain("payment clients");
    expect(cv.experience[0].highlights[0]).toContain("for clients.");
  });
  it("lists revisable fields and maps an evidence quote back to one", () => {
    const choices = cvFieldChoices(cv);
    expect(choices.map(c => c.field.kind)).toEqual(["summary", "experience"]);
    const field = cvFieldForEvidence(cv, "delivered kafka-based authentication workflows for clients");
    expect(field).toEqual({ kind: "experience", itemId: "exp-1", index: 0 });
    expect(cvFieldForEvidence(cv, "something entirely unrelated to this cv")).toBeNull();
  });
  it("only maps complete, unique evidence for review approval", () => {
    const original = cv.basics.summary;
    expect(exactCvFieldForEvidence(cv, original)?.field).toEqual({ kind: "summary" });
    expect(exactCvFieldForEvidence(cv, "backend payments")).toBeNull();
    const ambiguous = { ...cv, experience: cv.experience.map(item => ({ ...item, highlights: [original] })) };
    expect(exactCvFieldForEvidence(ambiguous, original)).toBeNull();
    const edited = writeCvField(cv, { kind: "summary" }, "Updated experience and additional evidence.");
    expect(edited && patchCvField(edited, { kind: "summary" }, original, "Built authentication and backend payments services for clients.")).toBeNull();
  });
  it("writeCvField does a free inline edit (looser than patch) but rejects empty / unknown", () => {
    const edited = writeCvField(cv, { kind: "summary" }, "Short bit.");
    expect(edited?.basics.summary).toBe("Short bit."); // under patch's 10-char floor, allowed here
    expect(writeCvField(cv, { kind: "summary" }, "   ")).toBeNull();
    expect(writeCvField(cv, { kind: "experience", itemId: "nope", index: 0 }, "x")).toBeNull();
  });
  it("fails closed for stale content or an unknown field", () => {
    expect(patchCvField(cv, { kind: "summary" }, "Old summary", "This has sufficient characters.")).toBeNull();
    expect(readCvField(cv, { kind: "experience", itemId: "not-found", index: 0 })).toBeNull();
    expect(parseCvField({ kind: "experience", itemId: "x", index: -1 })).toBeNull();
  });
});
