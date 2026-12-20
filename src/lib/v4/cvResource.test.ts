import { describe, expect, it } from "vitest";
import { sampleCV } from "@/lib/cv/sample";
import { isCvContent, isResourceRef, sameCvContent, sameResourceRef } from "./cvResource";

describe("shared CV resource contract", () => {
  const valid = { data: sampleCV, template: "aurora" };
  it("accepts the canonical CV schema and rejects malformed or oversized data", () => {
    expect(isCvContent(valid)).toBe(true);
    expect(isCvContent({ ...valid, template: "unknown" })).toBe(false);
    expect(isCvContent({ ...valid, data: { ...sampleCV, experience: [{ id: "x", highlights: [] }] } })).toBe(false);
    expect(isCvContent({ ...valid, data: { ...sampleCV, basics: { ...sampleCV.basics, summary: "x".repeat(30001) } } })).toBe(false);
    expect(isCvContent({ ...valid, data: { ...sampleCV, order: ["summary", "summary"] } })).toBe(false);
  });
  it("compares JSONB by value, preserving array order and template identity", () => {
    const reordered = { ...valid, data: Object.fromEntries(Object.entries(sampleCV).reverse()) as typeof sampleCV };
    expect(sameCvContent(valid, reordered)).toBe(true);
    expect(sameCvContent(valid, { ...valid, template: "noir" })).toBe(false);
    expect(sameCvContent(valid, { ...valid, data: { ...sampleCV, order: [...sampleCV.order].reverse() } })).toBe(false);
  });
  it("does not mistake matching content for matching document identity or revision", () => {
    const revision = { id: "a", updatedAt: "2026-12-20T00:00:00.000Z" };
    expect(isResourceRef(revision)).toBe(true);
    expect(isResourceRef({ ...revision, updatedAt: "invalid" })).toBe(false);
    expect(sameResourceRef(revision, { ...revision, id: "b" })).toBe(false);
    expect(sameResourceRef(revision, { ...revision, updatedAt: "2026-12-20T00:00:00.001Z" })).toBe(false);
    expect(sameResourceRef(null, undefined)).toBe(false);
  });
});
