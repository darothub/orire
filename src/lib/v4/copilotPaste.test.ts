import { describe, expect, it } from "vitest";
import { detectPaste } from "./copilotPaste";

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
