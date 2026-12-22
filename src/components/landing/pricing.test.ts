import { describe, expect, it } from "vitest";
import { PLANS, PLAN_ORDER } from "@/lib/plan/plan";
import { landingPlans, RECOMMENDED_PLAN } from "@/components/landing/pricing";

describe("landingPlans", () => {
  it("emits one row per plan, in canonical order", () => {
    const rows = landingPlans();
    expect(rows.map((r) => r.id)).toEqual(PLAN_ORDER);
  });

  it("formats the free plan as 'Free … forever' with a start CTA", () => {
    const free = landingPlans().find((r) => r.id === "free")!;
    expect(free.priceLabel).toBe("Free");
    expect(free.cadence).toBe("forever");
    expect(free.cta).toBe("Start free");
  });

  it("formats paid plans with a dollar price and monthly cadence", () => {
    for (const row of landingPlans().filter((r) => r.id !== "free")) {
      expect(row.priceLabel).toBe(`$${PLANS[row.id].price}`);
      expect(row.cadence).toBe("/ month");
      expect(row.cta).toBe(`Choose ${PLANS[row.id].label}`);
    }
  });

  it("highlights exactly the recommended plan", () => {
    const highlighted = landingPlans().filter((r) => r.highlighted);
    expect(highlighted).toHaveLength(1);
    expect(highlighted[0].id).toBe(RECOMMENDED_PLAN);
  });

  it("carries the real perks and blurb from the plan policy (no drift)", () => {
    for (const row of landingPlans()) {
      expect(row.perks).toEqual(PLANS[row.id].perks);
      expect(row.blurb).toBe(PLANS[row.id].blurb);
    }
  });

  it("lists the same full template catalog on every pricing card", () => {
    const first = landingPlans()[0].perks[0];
    expect(first).toMatch(/^All \d+ templates$/);
    for (const row of landingPlans()) {
      expect(row.perks[0]).toBe(first);
    }
  });
  it("displays lifetime and monthly usage correctly from canonical meters", () => {
    const rows = landingPlans();
    const free = rows.find((row) => row.id === "free")!;
    const pro = rows.find((row) => row.id === "pro")!;
    const career = rows.find((row) => row.id === "career")!;
    expect(free.usageDetails).toContain("AI refinements: 3 total, lifetime");
    expect(free.usageDetails).toContain("Copilot replies: 2 total, lifetime");
    expect(pro.usageDetails).toContain("Copilot replies: 30 per month");
    expect(career.usageDetails).toContain("Copilot replies: unlimited");
    expect(free.usageDetails).toContain("Job-match simulations: 1 total, lifetime");
    expect(free.usageDetails).toContain("PDF / Word downloads: 3 total, lifetime");
    expect(pro.usageDetails).toContain("AI refinements: 30 per month");
    expect(pro.usageDetails).toContain("PDF / Word downloads: unlimited");
    expect(career.usageDetails).toContain("AI refinements: unlimited (subject to fair use)");
  });
});
