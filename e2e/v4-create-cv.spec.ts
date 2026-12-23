import type { Page, TestInfo } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { test, expect, signIn } from "./fixtures";
import { sampleCV } from "../src/lib/cv/sample";

/**
 * Create CV in the Studio. Runs in the AI-off tier on accounts with no entitlement, which is the
 * point: building and saving a CV must work on the Free plan with every AI feature disabled.
 */
async function open(page: Page, path = "/app/studio/create") {
  await page.goto(path);
  const consent = page.getByRole("dialog", { name: "Cookie consent" });
  await consent.getByRole("button", { name: "Decline", exact: true }).click();
  await expect(consent).toBeHidden();
}
const sections = (page: Page) => page.getByRole("navigation", { name: "CV sections" });
const section = (page: Page, name: string) => sections(page).getByRole("button", { name: new RegExp(`^${name}`) });
const paper = (page: Page) => page.getByRole("complementary", { name: "CV preview" });
const save = (page: Page) => page.getByRole("button", { name: "Save CV" }).first();
const saved = (page: Page) => page.getByText("Saved to your Version library.");
async function shot(page: Page, info: TestInfo, name: string) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await info.attach(name, { body: await page.screenshot({ animations: "disabled", fullPage: true }), contentType: "image/png" });
}
async function startCv(page: Page, name: string) {
  await page.getByRole("textbox", { name: "CV name" }).fill(name);
  await page.getByRole("button", { name: "Start my CV" }).click();
  await expect(page.getByRole("heading", { name: "Contact details" })).toBeFocused();
}

test.describe("v4 Create CV", () => {
  test.skip(process.env.ORIRE_V4_ENABLED !== "true" || process.env.ORIRE_V4_ROLLOUT_MODE !== "public", "Runs in the V4 public tiers");

  test.beforeEach(async ({ page, db, e2eUser }) => {
    await db.user.update({ where: { id: e2eUser.id }, data: { emailVerified: new Date() } });
    await signIn(page);
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test("a Free user builds, fixes, saves and reopens a CV", async ({ page, db, e2eUser }, info) => {
    test.setTimeout(90_000);
    const aiCalls: string[] = [];
    page.on("request", (r) => { if (r.url().includes("/api/ai/") || r.url().includes("/api/occ/chat")) aiCalls.push(r.url()); });
    await open(page, "/app/studio");
    await page.getByRole("link", { name: "Create from scratch" }).click();
    await expect(page.getByRole("heading", { name: "Create a CV from scratch" })).toBeVisible();
    await shot(page, info, "start-desktop");
    await startCv(page, "Design roles");

    await page.getByRole("textbox", { name: "Full name" }).fill("Lola Lee");
    await page.getByRole("textbox", { name: "Job title you want" }).fill("Product Designer");
    await page.getByRole("textbox", { name: "Email" }).fill("lola@example.com");
    await expect(paper(page)).toContainText("Lola Lee");

    await page.getByRole("button", { name: "Next: Experience" }).click();
    await expect(page).toHaveURL(/section=experience/);
    await page.getByRole("button", { name: "+ Add your first role" }).click();
    await expect(page.getByRole("textbox", { name: "Job title" })).toBeFocused();
    await page.getByRole("textbox", { name: "Job title" }).fill("Senior Designer");
    await page.getByRole("textbox", { name: "Start" }).fill("Jan 2022");
    await page.getByRole("checkbox", { name: "I work here now" }).check();
    await page.getByRole("textbox", { name: "Bullet 1" }).fill("Redesigned onboarding, lifting activation by 24%");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("textbox", { name: "Bullet 2" })).toBeFocused();
    await page.keyboard.type("Responsible for the design system");
    await expect(paper(page)).toContainText("lifting activation by 24%");
    await shot(page, info, "experience-desktop");

    await section(page, "Skills").click();
    const skill = page.getByRole("textbox", { name: "Add skills to Skills" });
    await skill.fill("Figma, Research");
    await skill.press("Enter");
    await skill.fill("Prototyping");
    // Moving on without pressing Add must neither lose the skill nor swallow the click.
    await page.getByRole("button", { name: "Next: Projects" }).click();
    await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
    await expect(paper(page)).toContainText("Prototyping");

    await section(page, "Review").click();
    await shot(page, info, "review-desktop");
    await page.getByRole("button", { name: "Fix: Senior Designer: add the company" }).click();
    const company = page.getByRole("textbox", { name: "Company" });
    await expect(company).toBeFocused();
    await company.fill("Acme");
    await expect(section(page, "Experience")).toHaveAccessibleName("Experience, done");

    await save(page).click();
    await expect(saved(page)).toBeVisible();
    const stored = await db.document.findMany({ where: { userId: e2eUser.id } });
    expect(stored).toHaveLength(1);
    expect(stored[0].title).toBe("Design roles");
    expect(stored[0].data).toMatchObject({
      basics: { fullName: "Lola Lee" }, education: [],
      experience: [{ role: "Senior Designer", company: "Acme", current: true, highlights: ["Redesigned onboarding, lifting activation by 24%", "Responsible for the design system"] }],
      skills: [{ items: ["Figma", "Research", "Prototyping"] }],
    });

    await page.reload();
    await expect(page.getByRole("heading", { name: "Work experience" })).toBeVisible();
    await expect(paper(page)).toContainText("Acme");
    await page.goBack();
    await expect(page.getByRole("heading", { name: "Review and save" })).toBeVisible();

    await page.getByRole("navigation", { name: "Orire", exact: true }).getByRole("link", { name: "Version library" }).click();
    await expect(page.getByRole("article").filter({ hasText: "Design roles" })).toBeVisible();
    expect(aiCalls).toEqual([]);
  });

  test("starting a new CV keeps the current one, unsaved edits included", async ({ page, db, e2eUser }) => {
    const old = await db.document.create({ data: { userId: e2eUser.id, title: "Existing CV", template: "aurora", data: JSON.parse(JSON.stringify(sampleCV)) } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: old.id } });
    await open(page);
    await page.getByRole("button", { name: "Edit it section by section" }).click();
    await page.getByRole("textbox", { name: "Full name" }).fill("Edited A Moment Ago");
    // Straight on, inside the autosave delay.
    await page.getByRole("button", { name: "New CV" }).click();
    await startCv(page, "Second CV");
    await expect(page.getByRole("textbox", { name: "Full name" })).toHaveValue("");
    await page.getByRole("textbox", { name: "Full name" }).fill("Fresh Start");
    await save(page).click();
    await expect(saved(page)).toBeVisible();

    const docs = await db.document.findMany({ where: { userId: e2eUser.id } });
    expect(docs).toHaveLength(2);
    const names = Object.fromEntries(docs.map((d) => [d.title, (d.data as unknown as typeof sampleCV)]));
    expect(names["Existing CV"].basics.fullName).toBe("Edited A Moment Ago");
    expect(names["Existing CV"].experience).toHaveLength(sampleCV.experience.length);
    expect(names["Second CV"].basics.fullName).toBe("Fresh Start");
    expect(names["Second CV"].experience).toEqual([]);
  });

  test("says so when a save fails, keeps the text, and undoes a removed role", async ({ page, db, e2eUser }) => {
    await open(page);
    await startCv(page, "Offline CV");
    await section(page, "Experience").click();
    await page.getByRole("button", { name: "+ Add your first role" }).click();
    await page.getByRole("textbox", { name: "Job title" }).fill("Engineer");
    await page.getByRole("button", { name: "Remove Engineer" }).click();
    await expect(paper(page)).not.toContainText("Engineer");
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByRole("textbox", { name: "Job title" })).toHaveValue("Engineer");
    await save(page).click();
    await expect(saved(page)).toBeVisible();

    // Another tab saves the same CV first, so this tab's revision is stale.
    const doc = await db.document.findFirstOrThrow({ where: { userId: e2eUser.id } });
    await db.document.update({ where: { id: doc.id }, data: { updatedAt: new Date(Date.now() + 60_000) } });
    await page.getByRole("textbox", { name: "Job title" }).fill("Staff Engineer");
    await save(page).click();
    await expect(page.getByText("Your CV wasn’t saved.")).toBeVisible();
    await expect(saved(page)).toBeHidden();
    await expect(page.getByRole("textbox", { name: "Job title" })).toHaveValue("Staff Engineer");
  });

  test("works on a phone and passes the accessibility checks", async ({ page }, info) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    await shot(page, info, "start-mobile");
    await startCv(page, "Phone CV");
    await page.getByRole("textbox", { name: "Full name" }).fill("Lola Lee");
    await expect(paper(page)).toBeHidden();
    await page.getByRole("group", { name: "View" }).getByRole("button", { name: "Preview" }).click();
    await expect(paper(page)).toContainText("Lola Lee");
    await shot(page, info, "preview-mobile");
    await section(page, "Experience").click();
    await page.getByRole("button", { name: "+ Add your first role" }).click();
    await page.getByRole("textbox", { name: "Job title" }).fill("Senior Designer");
    await page.getByRole("textbox", { name: "Bullet 1" }).fill("Responsible for the design system");
    await shot(page, info, "experience-mobile");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    // Measure settled colours, not a frame of the theme cross-fade.
    await page.addStyleTag({ content: "*, *::before, *::after { transition: none !important; animation: none !important; }" });
    for (const [name, theme] of [["Experience", "dark"], ["Contact", "light"], ["Review", "light"], ["Review", "dark"]] as const) {
      await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
      await section(page, name).click();
      const axe = await new AxeBuilder({ page }).include(".v4-cvb").exclude(".v4-cvb-paper").analyze();
      expect(axe.violations.map((v) => `${name}/${theme} ${v.id}: ${v.nodes.map((n) => n.target).join(" ")} ${v.nodes[0].any[0]?.message ?? ""}`)).toEqual([]);
    }
  });
});
