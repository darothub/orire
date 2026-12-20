import { describe, expect, it } from "vitest";
import { isWorkspaceJobRef, normalizeWorkspaceJob, sameWorkspaceJob, sameWorkspaceJobRef, WORKSPACE_JOB_MIN, WORKSPACE_JOB_MAX } from "./workspaceJob";

describe("shared workspace job contract", () => {
  const ref = { id: "cworkspace123", updatedAt: "2026-12-20T09:00:00.000Z" };
  const description = "Senior Kotlin engineer working on the payments platform.";
  it("normalizes job text without inventing an application", () => {
    expect(normalizeWorkspaceJob({ description: "  " + description + "  ", applicationId: null })).toEqual({ description, applicationId: null });
    expect(normalizeWorkspaceJob({ description, applicationId: "capplication123" })).toEqual({ description, applicationId: "capplication123" });
  });
  it("rejects malformed or out-of-range jobs", () => {
    for (const value of [null, [], { description }, { description, applicationId: 123 }, { description, applicationId: "unknown!" }, { description: "x".repeat(WORKSPACE_JOB_MIN - 1), applicationId: null }, { description: "x".repeat(WORKSPACE_JOB_MAX + 1), applicationId: null }]) {
      expect(normalizeWorkspaceJob(value)).toBeNull();
    }
  });
  it("requires a resource identity and exact revision", () => {
    expect(isWorkspaceJobRef(ref)).toBe(true);
    expect(isWorkspaceJobRef({ ...ref, updatedAt: "yesterday" })).toBe(false);
    expect(isWorkspaceJobRef({ ...ref, id: "" })).toBe(false);
    expect(sameWorkspaceJobRef(ref, null)).toBe(false);
    expect(sameWorkspaceJobRef(null, null)).toBe(true);
    expect(sameWorkspaceJobRef(ref, { ...ref })).toBe(true);
    expect(sameWorkspaceJobRef(ref, { ...ref, updatedAt: "2026-12-20T09:00:00.001Z" })).toBe(false);
    expect(sameWorkspaceJob({ description, applicationId: null }, { description: " " + description, applicationId: "capplication123" })).toBe(false);
  });
});
