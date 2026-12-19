import { expect, it } from "vitest";
import { historyBoundary, historyCursor, messageBoundary, messagePage } from "./copilotHistory";

it("pages past the exact last title even for tied timestamps", () => {
  const updatedAt = new Date("2026-12-19T13:22:00.001Z");
  const cursor = historyCursor({ id: "c42", updatedAt });
  expect(historyBoundary(cursor)).toEqual({ OR: [{ updatedAt: { lt: updatedAt } }, { updatedAt, id: { lt: "c42" } }] });
});

it.each(["", "-1.c1", "123.", "123../x", "123.a/b", "0." + "a".repeat(101), "9".repeat(20) + ".c"])("rejects malformed history cursor %s", value => {
  expect(historyBoundary(value)).toBeNull();
});

it("returns a bounded chronological window with an exclusive preceding cursor", () => {
  const page = messagePage(Array.from({ length: 41 }, (_, i) => ({ sequence: 99 - i })));
  expect(page.messages.map(m => m.sequence)).toEqual(Array.from({ length: 40 }, (_, i) => i + 60));
  expect(page).toMatchObject({ start: 60, total: 100, nextBefore: 60 });
  expect(messagePage([{ sequence: 1 }, { sequence: 0 }])).toMatchObject({ start: 0, total: 2, nextBefore: null });
});

it("accepts only positive integer cursors and canonical version timestamps", () => {
  expect(messageBoundary("60", "2026-12-19T13:22:00.001Z")).toEqual({ before: 60, updatedAt: new Date("2026-12-19T13:22:00.001Z") });
  for (const cursor of ["0", "-1", "1.5", "2147483648", "abc"]) expect(messageBoundary(cursor, "2026-12-19T13:22:00.001Z")).toBeNull();
  expect(messageBoundary("60", "invalid")).toBeNull();
  expect(messageBoundary("60", null)).toBeNull();
});
