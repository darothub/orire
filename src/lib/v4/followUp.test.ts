import { describe, expect, it } from "vitest";
import { sampleCV } from "@/lib/cv/sample";
import type { SavedOccTurn } from "@/lib/occ/conversationSave";
import type { LastResult } from "./copilotTask";
import { blankCV } from "@/lib/cv/schema";
import { followUpGuidance, isGoAhead, newFigures, offerToContinue, offeredSubject, promisesEdits, recommendedSubject, remaining, requestedRewrite, requestsWholeCv, resolveFollowUp, subjectParts } from "./followUp";

const cv = structuredClone(sampleCV);
cv.basics.summary = "Backend engineer with 8 years in Kotlin, Java and Spring Boot.";
cv.experience = [
  { id: "a", company: "Northwind", role: "Senior Software Engineer", highlights: ["Built booking services.", "Led design reviews."] },
  { id: "b", company: "Fabrikam", role: "Engineer", highlights: ["Built reports."] },
];
const you = (text: string): SavedOccTurn => ({ role: "you", text });
const bot = (text: string): SavedOccTurn => ({ role: "OCC", text });
const bullets = "I want to review the bulletins under Northwind with the new entries below. Choose the strongest";
const last: LastResult = { intent: "refine", instruction: bullets, result: "", cv: "", description: "" };
const advice = "It’s solid for a senior backend profile. For Staff, I’d emphasize architecture influence and mentoring. If you want, I can help rewrite it to sound more Staff-level while keeping your Kotlin/Java/Spring Boot positioning.";
const reported = [you(bullets), bot("Comparing 13 new bullets with your CV."), you("What do you think about the summary for a Staff Backend Engineer?"), bot(advice)];
const scopeOf = (text: string, turns: SavedOccTurn[], previous?: LastResult) => {
  const r = resolveFollowUp(cv, text, turns, previous);
  return r.kind === "rewrite" ? [...r.subject.scope] : r.kind;
};

describe("follow-ups act on the latest subject", () => {
  it.each(["Do that", "do that please", "Yes, do it", "Go ahead", "yes", "Do that but keep it to three lines", "Make it shorter", "Rewrite it"])(
    "resolves the reported conversation to the summary only: %s", text => expect(scopeOf(text, reported, last)).toEqual(["summary"]));
  it("keeps the subject through a chain of follow-ups", () => {
    const turns = [...reported, you("Do that"), bot("Rewriting only your summary. This uses one monthly refine.")];
    expect(scopeOf("Make it shorter", turns, last)).toEqual(["summary"]);
  });
  it("takes the section from Copilot's offer when the question named none", () => {
    expect(scopeOf("Do that", [you("What is weakest for a Staff role?"), bot("The opening is generic. I can rewrite your summary to lead with scope.")], last)).toEqual(["summary"]);
  });
  it("leaves a follow-up to the last refine on that refine's exact scope", () => {
    expect(scopeOf("Make it shorter", [you(bullets), bot("Done.")], last)).toBe("none");
  });
  it.each([
    ["no clear part", [you("What is weakest for a Staff role?"), bot("Several areas. I can improve it if you want.")]],
    ["two parts", [you("What do you think about my summary and skills?"), bot("Both are fine. I can tighten them if you want, or make it sharper.")]],
    ["an unnamed bullet", [you("Is the bullet at Northwind strong?"), bot("It is vague. I can rewrite it.")]],
  ])("asks when the exchange has %s", (_, turns) => expect(scopeOf("Do that", turns, last)).toBe("ask"));
  it.each([
    ["Do that", [you("Tell me about my summary"), bot("It is clear and specific.")]],
    ["Do that", [you("What next for my summary?"), bot("I can draft a cover letter or rewrite it.")]],
    ["Make it shorter", [you("Draft a cover letter about my Northwind experience"), bot("Here it is.")]],
    ["Rewrite my skills", reported], ["Rewrite my CV", reported], ["Don't do that", reported], ["Do that thing with keywords", reported],
    ["Do you think that works?", reported], ["Do that", []],
  ] as [string, SavedOccTurn[]][])("does not take over: %s", (text, turns) => expect(scopeOf(text, turns, last)).toBe("none"));
  it("never treats a longer request as a bare go-ahead", () => {
    expect(isGoAhead("Yes")).toBe(true);
    expect(isGoAhead("Yes I led that team")).toBe(false);
    expect(isGoAhead("Make it shorter")).toBe(false);
  });
});

describe("choices when the subject is unclear", () => {
  const choices = (turns: SavedOccTurn[]) => {
    const r = resolveFollowUp(cv, "Do that", turns, last);
    return r.kind === "ask" ? r.subjects.map(s => s.label) : r.kind;
  };
  it("offers the parts that were discussed", () => {
    expect(choices([you("What do you think about my summary and skills?"), bot("Fine. I can tighten them if you want.")])).toEqual(["your summary", "your skills"]);
  });
  it("offers the likely parts when none was named", () => {
    expect(choices([you("What is weakest?"), bot("Several areas. I can improve it if you want.")])).toContain("your Engineer role at Fabrikam");
  });
  it("offers each bullet, and a chosen bullet resolves on its own", () => {
    expect(choices([you("Is the bullet at Northwind strong?"), bot("It is vague. I can rewrite it.")])).toEqual(["bullet 1 at Northwind", "bullet 2 at Northwind"]);
    expect(scopeOf("Make it shorter", [you("Bullet 2 at Northwind"), bot("Done.")], last)).toEqual(["exp:0"]);
  });
});

describe("follow-up guards", () => {
  it("passes advice as direction, limited to the subject and existing facts", () => {
    const r = resolveFollowUp(cv, "Do that", reported, last);
    if (r.kind !== "rewrite") throw new Error(r.kind);
    const guidance = followUpGuidance(r.subject, "Do that", last);
    expect(guidance.instruction).toMatch(/^Rewrite only your summary\. Change nothing else\./);
    expect(guidance.instruction).toContain("Staff-level");
    expect(guidance.instruction).toContain("Do not add figures");
    expect(guidance).not.toHaveProperty("previousInstruction");
    expect(JSON.stringify(guidance)).not.toContain("bulletins");
  });
  it("finds figures the CV does not contain", () => {
    expect(newFigures(cv, "Engineer with 8 years")).toEqual([]);
    expect(newFigures(cv, "Led 4500 engineers")).toEqual(["4500"]);
  });
});

describe("recommended next steps", () => {
  it("names only parts this CV has, and lets the user take one of them", () => {
    const subject = offeredSubject(cv, ["summary", "experience", "skills", "Contoso"], "Match the job", "Lead with ownership.")!;
    expect([...subject.scope].sort()).toEqual(["exp:0", "exp:1", "skills", "summary"]);
    expect(subject.label).toBe("your summary, your experience and your skills");
    expect(subjectParts(cv, subject).map(p => p.label)).toEqual(["your summary", "your experience", "your skills"]);
    expect(offeredSubject(cv, ["Northwind"], "", "")!.scope).toEqual(new Set(["exp:0"]));
    expect(offeredSubject(cv, ["Kubernetes"], "", "")).toBeNull();
    expect(subjectParts(cv, offeredSubject(cv, ["summary"], "", "")!)).toEqual([]);
  });
  it("notices an offer to edit however Copilot words it", () => {
    for (const text of ["If you want, I can propose the highest-impact edits by CV section.", "If you want, I can turn this into exact CV edits section by section.", "Shall I tailor it?"]) expect(promisesEdits(text), text).toBe(true);
    for (const text of ["Your summary is clear.", "I can write a cover letter.", "The edits are saved."]) expect(promisesEdits(text), text).toBe(false);
  });
});

it("knows what is left of a recommendation", () => {
  const all = offeredSubject(cv, ["summary", "skills", "Northwind"], "", "Lead with ownership.")!;
  const summary = offeredSubject(cv, ["summary"], "", "")!;
  const rest = remaining(cv, all, summary)!;
  expect([...rest.scope]).toEqual(["skills", "exp:0"]);
  expect(rest).toMatchObject({ label: "your skills and your Senior Software Engineer role at Northwind", advice: "Lead with ownership." });
  expect(remaining(cv, all, all)).toBeNull();
});

it("turns advice from the live run into a real recommendation, and plain advice into none", () => {
  const cv = blankCV();
  cv.experience = [{ id: "a", company: "Northwind", role: "Engineer", highlights: ["Built reports."] }];
  const promised = { text: "There isn’t an active proposal here to accept. If you want, I can start by refining Northwind, especially the delivery workflows bullet." };
  expect(recommendedSubject(cv, promised, "yes do that")?.scope).toEqual(new Set(["exp:0"]));
  const gap = { text: "The CV does not show Python or Kubernetes. Make the Northwind bullets more specific. If you want, I can suggest the highest-value sections to rewrite first." };
  expect(recommendedSubject(cv, gap, "What can be done to improve this CV to match the JD?")?.scope).toEqual(new Set(["exp:0"]));
  expect(recommendedSubject(cv, { text: "The Northwind bullets are clear." }, "Are they clear?")).toBeNull();
  expect(recommendedSubject(cv, { text: "If you want, I can refine Northwind.", offer: { do: "cover" } }, "x")).toBeNull();
});

describe("requests to rewrite named sections", () => {
  const cv = blankCV();
  cv.basics.summary = "Backend engineer.";
  cv.skills = [{ id: "s", category: "Languages", items: ["Java"] }];
  cv.experience = [{ id: "a", company: "Northwind", role: "Engineer", highlights: ["Built reports."] }];
  const said = "Improve the summary and tighten the skills section";
  const advice = "Your summary and skills are the best places to tighten alignment with Fabrikam. The summary should foreground backend work.";
  const both = new Set(["summary", "skills"]);

  it("always offers exactly what was named, whatever the reply left out or added", () => {
    expect(recommendedSubject(cv, { text: advice }, said)).toMatchObject({ scope: both, advice });
    expect(recommendedSubject(cv, { text: advice, offer: { do: "refine", targets: ["summary", "experience"] } }, said)?.scope).toEqual(both);
    expect(recommendedSubject(cv, { text: advice, offer: { do: "cover" } }, said)).toBeNull();
    expect(requestedRewrite(cv, "Please make my summary shorter but leave the skills as is")?.scope).toEqual(new Set(["summary"]));
  });
  it("leaves questions, exact edits and other tasks alone", () => {
    for (const text of ["What do you think about my summary?", "Shorten Northwind bullet 1", 'Improve the summary to say "Led"', "Improve my cover letter", "Don't rewrite my summary", "Make my headline Staff Engineer", "My skills are fine"]) {
      expect(requestedRewrite(cv, text), text).toBeNull();
    }
    expect(requestsWholeCv(cv, "improve my CV")).toBe(true);
    expect(requestsWholeCv(cv, "improve the summary of my CV")).toBe(false);
    expect(requestsWholeCv(cv, "What should my CV say?")).toBe(false);
  });
  it("goes on from the advice when a reply fails, but never after a no or a question", () => {
    const turns = [{ role: "you" as const, text: said }, { role: "OCC" as const, text: advice }];
    for (const text of ["Do that", "sim, por favor", said]) expect(offerToContinue(cv, text, turns)?.scope, text).toEqual(both);
    for (const text of ["No thanks", "Leave it", "Why?"]) expect(offerToContinue(cv, text, turns), text).toBeNull();
    expect(offerToContinue(cv, "Do that", [{ role: "OCC", text: "The role is in Lisbon." }])).toBeNull();
  });
});
