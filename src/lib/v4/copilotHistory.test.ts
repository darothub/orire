import { expect, it } from "vitest";
import { historyBoundary, historyCursor } from "./copilotHistory";

it("pages past the exact last title even for tied timestamps", () => {
  const updatedAt = new Date("2026-12-19T13:22:00.001Z");
  const cursor = historyCursor({ id: "c42", updatedAt });
  expect(historyBoundary(cursor)).toEqual({ OR: [{ updatedAt: { lt: updatedAt } }, { updatedAt, id: { lt: "c42" } }] });
});

it.each(["", "-1.c1", "123.", "123../x", "123.a/b", "0." + "a".repeat(101), "9".repeat(20) + ".c"])("rejects malformed history cursor %s", value => {
  expect(historyBoundary(value)).toBeNull();
});
