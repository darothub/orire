import { describe, expect, it } from "vitest";
import { COPILOT_AGENTS, actionLock, chatAccess, chatMeta } from "./copilot";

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
