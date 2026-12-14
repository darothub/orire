import { expect, it } from "vitest";
import { sessionVersionMatches } from "./sessionVersion";
it("accepts legacy JWTs only before the first revocation", () => {
  expect(sessionVersionMatches(undefined, 0)).toBe(true);
  expect(sessionVersionMatches(undefined, 1)).toBe(false);
});
it("rejects stale, malformed and future versions", () => {
  expect(sessionVersionMatches(2, 2)).toBe(true);
  for (const value of [0, 1, 3, -1, null, "2", NaN, 2.5]) expect(sessionVersionMatches(value, 2)).toBe(false);
});
