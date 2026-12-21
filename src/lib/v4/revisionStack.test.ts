import { describe, expect, it } from "vitest";
import { revisionTarget } from "./revisionStack";

const edit = (id: string) => ({ id, operation: "edit", targetRevisionId: null });
const apply = (id: string, operation: "undo" | "redo", targetRevisionId: string) => ({ id, operation, targetRevisionId });

describe("persistent revision cursor", () => {
  it("replays multiple undos and redos without treating them as new edits", () => {
    const events = [edit("a"), edit("b"), apply("c", "undo", "b"), apply("d", "undo", "a")];
    expect(revisionTarget(events, "undo")).toEqual({ ok: false, reason: "no-history" });
    expect(revisionTarget(events, "redo")).toEqual({ ok: true, id: "a" });
    events.push(apply("e", "redo", "a"));
    expect(revisionTarget(events, "redo")).toEqual({ ok: true, id: "b" });
    expect(revisionTarget(events, "undo")).toEqual({ ok: true, id: "a" });
    events.push(apply("f", "redo", "b"));
    expect(revisionTarget(events, "undo")).toEqual({ ok: true, id: "b" });
    expect(revisionTarget(events, "redo")).toEqual({ ok: false, reason: "no-history" });
  });

  it("invalidates redo on a divergent edit and fails closed on malformed history", () => {
    const events = [edit("a"), edit("b"), apply("c", "undo", "b"), edit("d")];
    expect(revisionTarget(events, "redo")).toEqual({ ok: false, reason: "no-history" });
    expect(revisionTarget(events, "undo")).toEqual({ ok: true, id: "d" });
    expect(revisionTarget([...events, apply("e", "redo", "b")], "undo")).toEqual({ ok: false, reason: "conflict" });
    expect(revisionTarget([edit("a"), edit("b"), apply("c", "undo", "a")], "redo")).toEqual({ ok: false, reason: "conflict" });
    expect(revisionTarget([], "undo")).toEqual({ ok: false, reason: "no-history" });
  });
  it("treats a selective restoration as a new undoable edit and clears prior redo", () => {
    const events = [edit("a"), edit("b"), apply("c", "undo", "b"),
      { id: "d", operation: "restore", targetRevisionId: "a" }];
    expect(revisionTarget(events, "undo")).toEqual({ ok: true, id: "d" });
    expect(revisionTarget(events, "redo")).toEqual({ ok: false, reason: "no-history" });
    expect(revisionTarget([...events, apply("e", "undo", "d")], "redo")).toEqual({ ok: true, id: "d" });
    expect(revisionTarget([edit("a"), { id: "b", operation: "restore", targetRevisionId: "foreign" }], "undo")).toEqual({ ok: false, reason: "conflict" });
  });

});
