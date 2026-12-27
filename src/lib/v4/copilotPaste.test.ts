import { describe, expect, it } from "vitest";
import { detectPaste } from "./copilotPaste";
import { classify } from "./copilotTask";
import { BULLET_COMPARISON } from "../../../e2e/bulletComparison";

const cv = "Jane Example\nWork Experience\nSoftware Engineer at Example Ltd\nSkills: Java and SQL";
const job = "We are hiring a backend engineer. Responsibilities include maintaining payment services.";
describe("document suggestions", () => {
  it.each([
    "How should I present my Java experience for this job?",
    "Review my CV for backend development",
    "What are the requirements for a job description?",
    "Please rewrite my Java developer experience and skills",
    "Focus on teaching mathematics to beginners.",
  ])("keeps ordinary chat intact: %s", value => expect(detectPaste(value)).toBeNull());
  it("recognises CV sections even though experience is also a job keyword", () => {
    expect(detectPaste(cv)).toEqual({ kind: "cv", text: cv, instruction: "" });
  });
  it("recognises a job advert on its own", () => {
    expect(detectPaste(job)).toEqual({ kind: "job", text: job, instruction: "" });
  });
  it.each(["Tailor my CV for this job\n\n" + job, job + "\n\nTailor my CV for this job", "Tailor my CV for this job: " + job])("isolates a request from a posting", value => {
    expect(detectPaste(value)).toEqual({ kind: "job", text: job, instruction: "Tailor my CV for this job" });
  });
  it("handles CRLF, labels and long documents", () => {
    const text = job.repeat(25);
    expect(detectPaste("Simulate my fit\r\nJD:\r\n" + text)).toEqual({ kind: "job", text, instruction: "Simulate my fit" });
    expect(detectPaste("Review my CV\n" + cv)).toEqual({ kind: "cv", text: cv, instruction: "Review my CV" });
  });
  it("keeps job duties in the document", () => {
    const text = job + "\nWrite maintainable code";
    expect(detectPaste(text)?.instruction).toBe("");
  });
});

describe("requests that carry new bullets", () => {
  it("never offers the reported comparison as a CV or job description", () => {
    expect(BULLET_COMPARISON.length).toBeGreaterThan(2000);
    expect(detectPaste(BULLET_COMPARISON)).toBeNull();
    expect(classify(BULLET_COMPARISON)).toBe("review");
  });
  it.each([
    "Compare my bullets at Acme with these and pick the best\n\n",
    "Please replace the bullet points under Acme with the ones below\n",
    "I’d like you to choose the strongest achievements for Acme\n",
  ])("keeps the request whole: %s", ask => expect(detectPaste(ask + BULLET_COMPARISON.split("\n").slice(2).join("\n"))).toBeNull());
  it("still separates a real CV or job from the request above it", () => {
    expect(detectPaste("I want to review my CV\n" + cv)).toEqual({ kind: "cv", text: cv, instruction: "I want to review my CV" });
    expect(detectPaste("Review the bullets in this CV\n" + cv)).toEqual({ kind: "cv", text: cv, instruction: "Review the bullets in this CV" });
    expect(detectPaste("Review my bullets for this job\n\n" + job)).toEqual({ kind: "job", text: job, instruction: "Review my bullets for this job" });
  });
});
