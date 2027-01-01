import { describe, expect, it } from "vitest";
import { COPILOT_AGENTS, actionLock, asksToTailor, chatAccess, chatMeta, namedAction } from "./copilot";

describe("v4 copilot panel", () => {
  it("offers distinct, labelled agents with Auto as the default", () => {
    expect(COPILOT_AGENTS.map(a => a.id)).toEqual(["auto", "review", "simulate", "refine", "interview", "cover"]);
    expect(new Set(COPILOT_AGENTS.map((a) => a.id)).size).toBe(COPILOT_AGENTS.length);
    expect(COPILOT_AGENTS.every((a) => a.label.length > 0 && a.hint.length > 0)).toBe(true);
  });

  it("describes save status without assuming both attachments were retained", () => {
    expect(chatMeta(false)).toBe("Not saved");
    expect(chatMeta(true)).toBe("Saved chat");
  });
});

describe("chatAccess", () => {
  it("lets chat through until the plan's replies are spent", () => {
    expect(chatAccess(undefined)).toBe("ok");
    expect(chatAccess({ cap: 2, used: 1 })).toBe("ok");
    expect(chatAccess({ cap: 2, used: 2 })).toBe("no-replies");
    expect(chatAccess({ cap: 2, used: 4 })).toBe("no-replies");
    expect(chatAccess({ cap: null, used: 900 })).toBe("ok");
  });
});

describe("actionLock", () => {
  it("never locks Career, or an unknown plan", () => {
    expect(actionLock("career", "interview")).toBeNull();
    expect(actionLock(undefined, "review")).toBeNull();
  });
  it("keeps review and match behind Career, like the Studio", () => {
    for (const intent of ["review", "match"] as const) {
      expect(actionLock("free", intent)).toBe("career");
      expect(actionLock("pro", intent)).toBe("career");
    }
  });
  it("opens interview practice to Pro (with its allowance) and keeps Free out", () => {
    expect(actionLock("free", "interview")).toBe("pro");
    expect(actionLock("pro", "interview")).toBeNull();
  });
  it("opens Refine to every plan and the cover letter to paid plans", () => {
    expect(actionLock("free", "refine")).toBeNull();
    expect(actionLock("free", "cover")).toBe("pro");
    expect(actionLock("pro", "cover")).toBeNull();
  });
});

it("reads refine and tailor requests for the whole CV, and nothing narrower", () => {
  for (const text of ["refine", "refine the CV", "Refine my whole CV."]) expect(namedAction(text), text).toBe("refine");
  for (const text of ["refine the summary", "refine the CV summary"]) expect(namedAction(text), text).toBeNull();
  for (const text of ["Tailor the active CV to the job description below", "please tailor my CV", "Adapt my CV to this role"]) expect(asksToTailor(text), text).toBe(true);
  for (const text of ["Tailor my summary to the job", "How do I tailor my CV?", "Tailor my CV to the job but keep the skills"]) expect(asksToTailor(text), text).toBe(false);
});
