import { describe, expect, it } from "vitest";
import type { CVData } from "@/lib/cv/schema";
import { figuresIn, flagClaims, flaggedIds, flaggedNumbers } from "./claimCheck";
import { diffCv } from "./cvDiff";

const cv = {
  basics: { fullName: "A Example", title: "Engineer", summary: "Backend engineer.", email: "", phone: "", location: "", links: [] },
  experience: [
    { id: "1", company: "Northwind", role: "Engineer", startDate: "2020", endDate: "2022", highlights: ["Reduced latency by 27%.", "Served 1,000 users."] },
    { id: "2", company: "Contoso", role: "Lead Engineer", startDate: "2022", highlights: ["Maintained services."] },
  ],
  projects: [{ id: "p", name: "Fabrikam", highlights: ["Built an app."] }],
  skills: [{ id: "s", category: "Languages", items: ["Java 17"] }], education: [], certifications: [], order: [],
} as unknown as CVData;

const flags = (edit: (next: CVData) => void, confirmed?: string) => {
  const next = structuredClone(cv);
  edit(next);
  return flagClaims(cv, diffCv(cv, next), confirmed)[0].flags;
};

describe("flagClaims", () => {
  it("flags a figure that is nowhere in the CV", () => {
    expect(flags(n => { n.experience[1].highlights = ["Cut costs by 45%."]; })).toEqual(["Not in your CV: 45."]);
    expect(flags(n => { n.projects[0].highlights = ["Built an app for 300 users."]; })).toEqual(["Not in your CV: 300."]);
  });
  it("flags a real figure moved to another employer, but not in the summary", () => {
    expect(flags(n => { n.experience[1].highlights = ["Cut latency by 27%."]; })).toEqual(["From another part of your CV: 27."]);
    expect(flags(n => { n.basics.summary = "Backend engineer who cut latency by 27%."; })).toBeUndefined();
  });
  it("flags new leadership, ownership and recognition", () => {
    expect(flags(n => { n.experience[0].highlights[0] = "Led a team and owned strategy, reducing latency by 27%."; }))
      .toEqual(["New claim: “Led”, “owned”, “strategy”."]);
    expect(flags(n => { n.basics.summary = "Award-winning backend engineer."; })).toEqual(["New claim: “Award”."]);
  });
  it("accepts claims the same entry supports, figures from skills and names with digits", () => {
    expect(flags(n => { n.experience[1].highlights = ["Led service maintenance."]; })).toBeUndefined();
    expect(flags(n => { n.experience[0].highlights = ["Cut latency 27% for 1000 users with Java 17 on EC2."]; })).toBeUndefined();
  });
  it("accepts what the user typed for this request", () => {
    expect(flags(n => { n.experience[1].highlights = ["Cut costs by 45%."]; }, "Say I cut costs by 45%")).toBeUndefined();
  });
  it("keeps flagged changes out of the default selection", () => {
    const next = structuredClone(cv);
    next.basics.summary = "Backend engineer for APIs.";
    next.experience[1].highlights = ["Cut costs by 45%."];
    const changes = flagClaims(cv, diffCv(cv, next));
    expect([...flaggedIds(changes)]).toEqual(["exp:1"]);
    expect([...flaggedNumbers(changes)]).toEqual([2]);
  });
});
it("reads figures by value", () => expect(figuresIn("1,000 users, 2.5x, OAuth2")).toEqual(["1000", "2.5"]));
