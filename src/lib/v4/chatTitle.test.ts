import { describe, expect, it } from "vitest";
import { chatTitle, roleFromJob } from "./chatTitle";

const posting = "We are hiring a Senior Backend Engineer to build payment services. Java and SQL required.";
describe("chat titles", () => {
  it("names the role on a stock request and leaves a specific one alone", () => {
    expect(chatTitle("Refine my CV", posting, [])).toBe("Refine my CV · Senior Backend Engineer");
    expect(chatTitle("Which of my projects should I lead with?", posting, [])).toBe("Which of my projects should I lead with?");
    expect(chatTitle("Review my CV", "", [])).toBe("Review my CV");
  });
  it("numbers repeats, ignoring case", () => {
    expect(chatTitle("Review my CV", "", ["review my cv"])).toBe("Review my CV (2)");
    expect(chatTitle("Review my CV", "", ["Review my CV", "Review my CV (2)"])).toBe("Review my CV (3)");
  });
  it("shortens at a word and stays within the save limit", () => {
    const title = chatTitle("Please help me explain a two year career break to a hiring manager in fintech", "", []);
    expect(title).toBe("Please help me explain a two year career break…");
    expect(chatTitle("x".repeat(500), "", []).length).toBeLessThanOrEqual(70);
  });
  it("reads a role only when the job states one", () => {
    expect(roleFromJob("Job title: Data Engineer\nWe build pipelines.")).toBe("Data Engineer");
    expect(roleFromJob("Platform Engineer\nAcme\nResponsibilities include Go.")).toBe("Platform Engineer");
    expect(roleFromJob("About the role\nYou will write Java.")).toBeNull();
    expect(roleFromJob("Responsibilities include Java services and database development.")).toBeNull();
  });
});
