import type { Page } from "@playwright/test";
import type { PrismaClient } from "@prisma/client";
import { test, expect, signIn, withDemoAccount, type DemoPlan } from "./fixtures";
import { sampleCV } from "../src/lib/cv/sample";
import type { CVData } from "../src/lib/cv/schema";

/**
 * CV Studio, end to end, the way people use it: moving between screens, editing, exporting and
 * working with Copilot beside the page. Only AI replies are stubbed; saving, plan limits, history
 * and navigation are real.
 */
const ORIGINAL = "Developed Java payment services for clients.";
const REWRITE = "Developed payment services using Java for clients.";
const JOB = "We are hiring a Senior Backend Engineer to build payment services. Java, Kafka and SQL are required.";
const cv = { ...sampleCV, basics: { ...sampleCV.basics, summary: ORIGINAL } };

/** Every field filled in. A field added to the CV won't compile here until it has a value, and then Details must offer it. */
type Complete<T> = T extends (infer U)[] ? Complete<U>[] : T extends object ? { [K in keyof T]-?: Complete<T[K]> } : T;
const DETAILS_TEXT = "First-class honours. Dissertation on settling payments between banks without a shared clock.";
const CERTIFICATE = "Certified Professional in Secure Payment Systems and Distributed Ledgers";
const fullCv: Complete<CVData> = {
  basics: { fullName: "Ada Reis", title: "Backend Engineer", email: "ada@example.test", phone: "+351 911 111 111", location: "Lyon, France", summary: "Builds payment systems.", links: [{ id: "l1", label: "Portfolio", url: "ada.example.test" }] },
  experience: [{ id: "e1", company: "Fabrikam", role: "Engineer", location: "United Kingdom", startDate: "2019", endDate: "2021", current: false, highlights: ["Cut settlement time by 40%."] }],
  education: [{ id: "d1", institution: "University of Lagos", degree: "BSc", field: "Distributed systems", startDate: "2012", endDate: "2016", details: DETAILS_TEXT }],
  skills: [{ id: "s1", category: "Languages", items: ["Kotlin"] }],
  projects: [{ id: "p1", name: "Ledger", role: "Maintainer", url: "github.com/ada/ledger", startDate: "2022", endDate: "2023", highlights: ["Built the ledger."] }],
  certifications: [{ id: "c1", name: CERTIFICATE, issuer: "Payments Institute", date: "2024", url: "certs.example.test/1" }],
  order: ["summary", "experience", "education", "skills", "projects", "certifications"],
};

const menu = (page: Page) => page.getByRole("navigation", { name: "Orire", exact: true });
const tools = (page: Page) => page.getByRole("navigation", { name: "Studio tools" });
const paper = (page: Page) => page.getByRole("region", { name: "CV preview", exact: true });
const copilot = (page: Page) => page.getByRole("complementary", { name: "Career Copilot" });
const composer = (page: Page) => page.getByRole("textbox", { name: "Message the Career Copilot" });
const thread = (page: Page) => page.getByRole("log", { name: "Conversation messages" });
const approval = (page: Page) => page.getByRole("region", { name: "Confirm CV changes" });
const template = (page: Page, name: string) => page.getByRole("group", { name: "Template" }).getByRole("button", { name, exact: true });
const saveProblem = (page: Page) => page.getByRole("alert").filter({ hasText: "Your latest changes aren’t saved." });

async function addCv(db: PrismaClient, userId: string, data: CVData = cv, title = "Journey CV") {
  const doc = await db.document.create({ data: { userId, title, template: "aurora", data: JSON.parse(JSON.stringify(data)) } });
  await db.user.update({ where: { id: userId }, data: { activeDocumentId: doc.id } });
  return doc;
}
async function open(page: Page, path = "/app/studio") {
  await page.goto(path);
  const consent = page.getByRole("dialog", { name: "Cookie consent" });
  await consent.getByRole("button", { name: "Decline", exact: true }).click();
  await expect(consent).toBeHidden();
}
async function openStudioWithCopilot(page: Page) {
  await open(page);
  await expect(paper(page)).toContainText(ORIGINAL);
  await page.getByRole("button", { name: "Copilot", exact: true }).click();
  await expect(copilot(page)).toBeVisible();
}
async function ask(page: Page, message: string) {
  await composer(page).fill(message);
  await composer(page).press("Enter");
}
const useStudioCv = (page: Page) => page.getByRole("button", { name: "Use active Studio CV" }).click();
async function setStudioJob(page: Page) {
  await tools(page).getByRole("link", { name: "Simulate" }).click();
  await page.getByPlaceholder("Paste the full job posting here.").fill(JOB);
  await tools(page).getByRole("link", { name: "Edit" }).click();
  await expect(paper(page)).toBeVisible();
}
/** Copilot offers the Studio job for confirmation before it uses it. */
async function confirmJob(page: Page) {
  const editor = page.getByRole("group", { name: "Job attachment" });
  await expect(editor.getByRole("textbox", { name: "Job description" })).toHaveValue(JOB);
  await editor.getByRole("button", { name: "Done", exact: true }).click();
}
async function stubReview(page: Page) {
  await page.route("**/api/occ/advise", route => route.fulfill({ json: { advice: { summary: "Review fixture", nextSteps: [], disclaimer: "Verify recommendations.",
    recommendations: [{ requirement: "Clarity", assessment: "supported", cvEvidence: ORIGINAL, sampleWording: REWRITE, suggestion: "Rephrase the evidence.", question: null }] } } }));
}
async function stubRefine(page: Page, delay = 0) {
  await page.route("**/api/ai/refine", async route => {
    if (delay) await new Promise(done => setTimeout(done, delay));
    await route.fulfill({ json: { ok: true, raw: JSON.stringify({ summary: REWRITE }) } });
  });
}
const stored = (db: PrismaClient, id: string) => db.document.findUniqueOrThrow({ where: { id } });
async function expectSaved(db: PrismaClient, id: string, expected: { template?: string; summary?: string }) {
  await expect.poll(async () => {
    const doc = await stored(db, id);
    return { template: doc.template, summary: (doc.data as unknown as typeof cv).basics.summary };
  }).toMatchObject(expected);
}

test.describe("CV Studio journeys", () => {
  test.skip(process.env.ORIRE_OCC_ENABLED !== "true" || process.env.ORIRE_V4_ROLLOUT_MODE !== "public", "Runs in the V4 Copilot tier");

  test.beforeEach(async ({ page, db, e2eUser }) => {
    await db.user.update({ where: { id: e2eUser.id }, data: { emailVerified: new Date() } });
    await db.entitlement.create({ data: { userId: e2eUser.id, plan: "career" } });
    await signIn(page);
    await page.setViewportSize({ width: 1600, height: 950 });
  });

  for (const plan of ["free", "pro", "career"] as DemoPlan[]) {
    test(`a ${plan} account can visit every screen, meets its own limits, and keeps its CV`, async ({ page, db }, info) => {
      test.setTimeout(90_000);
      await withDemoAccount(page, db, plan, async user => {
        const errors: string[] = [];
        page.on("pageerror", error => errors.push(error.message));
        const doc = await addCv(db, user.id);
        await open(page);
        await template(page, "Noir").click();
        await expectSaved(db, doc.id, { template: "noir" });

        for (const [tab, path] of [["Create", "create"], ["Job description", "job"], ["Simulate", "simulate"], ["Refine", "refine"], ["Interview", "interview"]]) {
          await tools(page).getByRole("link", { name: tab, exact: true }).click();
          await expect(page).toHaveURL(new RegExp(`/app/studio/${path}$`));
          await expect(tools(page).getByRole("link", { name: tab, exact: true })).toHaveAttribute("aria-current", "page");
        }
        const interviewLock = page.getByRole("heading", { name: "Interview practice is on Pro and Career" });
        if (plan === "free") await expect(interviewLock).toBeVisible();
        else await expect(interviewLock).toHaveCount(0);

        for (const [name, path, heading] of [["Cover Letter", "cover-letter", "Cover Letter"], ["Applications", "applications", "Applications"], ["Version library", "library", "Version library"], ["Export", "export", "Export"], ["Plan & billing", "plan", "Plan & billing"]]) {
          await menu(page).getByRole("link", { name, exact: true }).click();
          await expect(page).toHaveURL(new RegExp(`/app/${path}$`));
          await expect(page.getByRole("heading", { level: 1, name: new RegExp(heading) })).toBeVisible();
          if (path === "cover-letter") {
            const lock = page.getByRole("heading", { name: "Cover letters are included in Pro and Career" });
            if (plan === "free") await expect(lock).toBeVisible();
            else await expect(page.getByRole("button", { name: "Generate cover letter" })).toBeVisible();
          }
        }
        await page.getByRole("link", { name: "← Back to Export" }).click();
        await expect(page).toHaveURL(/\/app\/export$/);
        await page.goBack();
        await menu(page).getByRole("link", { name: "CV Studio", exact: true }).click();
        await expect(paper(page)).toContainText(ORIGINAL);
        await expect(template(page, "Noir")).toHaveAttribute("aria-pressed", "true");
        await page.reload();
        await expect(template(page, "Noir")).toHaveAttribute("aria-pressed", "true");
        await expect(paper(page)).toContainText(ORIGINAL);
        expect(errors).toEqual([]);
        await info.attach(`studio-${plan}`, { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
      });
    });
  }

  test("edits to bullets, sections and template are all there after a reload", async ({ page, db, e2eUser }) => {
    const doc = await addCv(db, e2eUser.id);
    await open(page);
    const bullet = "Led the payments migration to Kotlin.";
    await page.getByRole("complementary").getByRole("textbox", { name: "Bullet" }).first().fill(bullet);
    await expect(paper(page)).toContainText(bullet);
    await page.getByRole("navigation", { name: "Blocks" }).getByRole("checkbox", { name: /Certifications/ }).uncheck();
    await template(page, "Noir").click();
    await expect.poll(async () => {
      const row = await stored(db, doc.id);
      const data = row.data as unknown as typeof cv;
      return [data.experience[0].highlights[0], data.order.includes("certifications"), row.template];
    }).toEqual([bullet, false, "noir"]);
    await page.reload();
    await expect(paper(page)).toContainText(bullet);
    await expect(page.getByRole("navigation", { name: "Blocks" }).getByRole("checkbox", { name: /Certifications/ })).not.toBeChecked();
    await expect(template(page, "Noir")).toHaveAttribute("aria-pressed", "true");
  });

  const bookkeeping: Record<string, (page: Page, db: PrismaClient, id: string) => Promise<void>> = {
    "exporting it": async (page, db, id) => {
      await menu(page).getByRole("link", { name: "Export", exact: true }).click();
      const download = page.waitForEvent("download");
      await page.getByRole("button", { name: "Download .docx" }).click();
      await download;
      await expect.poll(async () => (await stored(db, id)).lastExportedAt).not.toBeNull();
    },
    "sharing it": async (page, db, id) => {
      await menu(page).getByRole("link", { name: "Version library", exact: true }).click();
      await page.getByRole("button", { name: "Share link", exact: true }).click();
      await expect.poll(async () => (await stored(db, id)).shareToken).not.toBeNull();
    },
    "renaming it": async (page, db, id) => {
      await menu(page).getByRole("link", { name: "Version library", exact: true }).click();
      await page.getByRole("button", { name: "More actions for Journey CV" }).click();
      await page.getByRole("menuitem", { name: /Rename/ }).click();
      await page.getByRole("textbox", { name: /name/i }).last().fill("Renamed CV");
      await page.keyboard.press("Enter");
      await expect.poll(async () => (await stored(db, id)).title).toBe("Renamed CV");
    },
  };
  for (const [action, act] of Object.entries(bookkeeping)) {
    test(`a CV still saves, and Copilot can still change it, after ${action}`, async ({ page, db, e2eUser }) => {
      await stubReview(page);
      const doc = await addCv(db, e2eUser.id);
      const revision = (await stored(db, doc.id)).updatedAt;
      await open(page);
      await expect(paper(page)).toContainText(ORIGINAL);
      await act(page, db, doc.id);
      expect((await stored(db, doc.id)).updatedAt).toEqual(revision);
      await menu(page).getByRole("link", { name: "CV Studio", exact: true }).click();
      await template(page, "Noir").click();
      await expectSaved(db, doc.id, { template: "noir" });
      await page.getByRole("button", { name: "Copilot", exact: true }).click();
      await ask(page, "Review my CV");
      await useStudioCv(page);
      await thread(page).getByRole("button", { name: "Apply to my CV", exact: true }).click();
      await approval(page).getByRole("button", { name: "Approve and update Studio" }).click();
      await expect(thread(page).getByText("Approved changes applied to your Studio CV.")).toBeVisible();
      await expectSaved(db, doc.id, { template: "noir", summary: REWRITE });
      await expect(saveProblem(page)).toHaveCount(0);
    });
  }

  test("changing the template keeps an open approval, and approving uses the new template", async ({ page, db, e2eUser }, info) => {
    await stubReview(page);
    const doc = await addCv(db, e2eUser.id);
    await openStudioWithCopilot(page);
    await ask(page, "Review my CV");
    await useStudioCv(page);
    await thread(page).getByRole("button", { name: "Apply to my CV", exact: true }).click();
    await expect(approval(page)).toContainText(REWRITE);
    await template(page, "Noir").click();
    await expectSaved(db, doc.id, { template: "noir", summary: ORIGINAL });
    await expect(approval(page)).toContainText(REWRITE);
    await expect(thread(page).getByText(/draft has changed|Studio changed/)).toHaveCount(0);
    await info.attach("approval-after-template-change", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await approval(page).getByRole("button", { name: "Approve and update Studio" }).click();
    await expectSaved(db, doc.id, { template: "noir", summary: REWRITE });
    await expect(paper(page)).toContainText(REWRITE);
  });

  test("a suggestion can still be applied after the template changes", async ({ page, db, e2eUser }) => {
    await stubReview(page);
    const doc = await addCv(db, e2eUser.id);
    await openStudioWithCopilot(page);
    await ask(page, "Review my CV");
    await useStudioCv(page);
    const apply = thread(page).getByRole("button", { name: "Apply to my CV", exact: true });
    await expect(apply).toBeVisible();
    await template(page, "Noir").click();
    await expectSaved(db, doc.id, { template: "noir" });
    await apply.click();
    await approval(page).getByRole("button", { name: "Approve and update Studio" }).click();
    await expectSaved(db, doc.id, { template: "noir", summary: REWRITE });
  });

  test("a content edit in Studio still cancels an approval made for the old text", async ({ page, db, e2eUser }) => {
    await stubReview(page);
    await addCv(db, e2eUser.id);
    await openStudioWithCopilot(page);
    await ask(page, "Review my CV");
    await useStudioCv(page);
    await thread(page).getByRole("button", { name: "Apply to my CV", exact: true }).click();
    await expect(approval(page)).toBeVisible();
    await page.getByRole("textbox", { name: "Bullet" }).first().fill("Changed by hand.");
    await expect(approval(page)).toHaveCount(0);
    await expect(thread(page).getByText("Studio changed. Review the latest CV before requesting edits again.")).toBeVisible();
  });

  test("a template picked while an approval is saving is kept and saved", async ({ page, db, e2eUser }) => {
    await stubReview(page);
    const doc = await addCv(db, e2eUser.id);
    await openStudioWithCopilot(page);
    let release = () => {};
    const held = new Promise<void>(done => { release = done; });
    await page.route("**/api/v4/cv-resources?approvedEdit=true", async route => {
      const response = await route.fetch();
      await held;
      await route.fulfill({ response });
    });
    await ask(page, "Review my CV");
    await useStudioCv(page);
    await thread(page).getByRole("button", { name: "Apply to my CV", exact: true }).click();
    await approval(page).getByRole("button", { name: "Approve and update Studio" }).click();
    await expectSaved(db, doc.id, { summary: REWRITE });
    await template(page, "Noir").click();
    release();
    await expect(paper(page)).toContainText(REWRITE);
    await expectSaved(db, doc.id, { template: "noir", summary: REWRITE });
    await expect(saveProblem(page)).toHaveCount(0);
  });

  for (const choice of ["mine", "saved"] as const) {
    test(`a CV changed in another tab offers a choice, and keeping ${choice} works`, async ({ page, db, e2eUser }, info) => {
      const doc = await addCv(db, e2eUser.id);
      await open(page);
      await expect(paper(page)).toContainText(ORIGINAL);
      const other = "Written in another tab.";
      await db.document.update({ where: { id: doc.id }, data: { data: JSON.parse(JSON.stringify({ ...cv, basics: { ...cv.basics, summary: other } })) } });
      await template(page, "Noir").click();
      await expect(saveProblem(page)).toBeVisible();
      await info.attach("save-problem", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
      await expectSaved(db, doc.id, { template: "aurora", summary: other });
      await saveProblem(page).getByRole("button", { name: choice === "mine" ? "Keep and save mine" : "Discard mine, load saved" }).click();
      await expect(saveProblem(page)).toHaveCount(0);
      await expect(paper(page)).toContainText(choice === "mine" ? ORIGINAL : other);
      await expectSaved(db, doc.id, choice === "mine" ? { template: "noir", summary: ORIGINAL } : { template: "aurora", summary: other });
      // Saving works again afterwards.
      await template(page, "Aurora").click();
      await template(page, "Noir").click();
      await expectSaved(db, doc.id, { template: "noir" });
    });
  }

  test("a Copilot refine opens in Studio, survives other screens, and can be applied there", async ({ page, db, e2eUser }, info) => {
    await stubRefine(page);
    const doc = await addCv(db, e2eUser.id);
    await openStudioWithCopilot(page);
    await ask(page, "Refine my CV");
    await useStudioCv(page);
    await expect(page).toHaveURL(/\/app\/studio\/refine$/);
    const main = page.getByRole("main");
    const proposed = main.getByRole("heading", { name: "1 change proposed" });
    await expect(proposed).toBeInViewport();
    // Not hidden behind the bar that stays at the top of the page.
    expect(await proposed.evaluate(e => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + 5, r.y + r.height / 2)); })).toBe(true);
    await expect(copilot(page)).toBeVisible();
    await expect(thread(page).getByRole("button", { name: "Apply 1 change" })).toBeVisible();
    await info.attach("refine-in-studio", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await tools(page).getByRole("link", { name: "Edit" }).click();
    await template(page, "Noir").click();
    await tools(page).getByRole("link", { name: "Refine" }).click();
    await expect(main.getByRole("heading", { name: "1 change proposed" })).toBeVisible();
    await main.getByRole("button", { name: "Apply 1 change" }).click();
    await expectSaved(db, doc.id, { template: "noir", summary: REWRITE });
  });

  test("a claim the CV does not support starts as skipped in Copilot and Studio, and is accepted on its own", async ({ page, db, e2eUser }, info) => {
    const claim = "Led a team that cut costs by 97%.";
    await page.route("**/api/ai/refine", route => route.fulfill({ json: { ok: true, raw: JSON.stringify({ summary: REWRITE, experience: [{ ref: 0, highlights: [claim] }] }) } }));
    const doc = await addCv(db, e2eUser.id, { ...cv, experience: [{ id: "e1", company: "Northwind", role: "Engineer", startDate: "2020", endDate: "2022", highlights: ["Maintained billing services."] }] });
    await openStudioWithCopilot(page);
    await ask(page, "Refine my CV");
    await useStudioCv(page);
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { name: "2 changes proposed" })).toBeVisible();
    await expect(thread(page).getByText("Not in your CV: 97. New claim: “Led”.")).toBeVisible();
    await expect(thread(page).getByRole("button", { name: "Apply 1 change" })).toBeVisible();
    // The saved chat keeps the warning, so reopening it never shows the claim as an ordinary suggestion.
    await expect.poll(async () => JSON.stringify((await db.occMessage.findMany({ where: { conversation: { userId: e2eUser.id } }, select: { record: true } }))))
      .toContain("Check this claim. Not in your CV: 97.");
    const flagged = main.locator(".v4-change").filter({ hasText: claim });
    await expect(flagged).toContainText("Skipped until you accept it.");
    await expect(main.getByRole("button", { name: "Accept all" })).toBeDisabled();
    await flagged.scrollIntoViewIfNeeded();
    await info.attach("unsupported-claim", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await flagged.getByRole("button", { name: "Accept", exact: true }).click();
    await expect(flagged).toContainText("You accepted it.");
    await expect(main.getByRole("button", { name: "Apply 2 changes" })).toBeEnabled();
    await flagged.getByRole("button", { name: "Skip", exact: true }).click();
    await main.getByRole("button", { name: "Apply 1 change" }).click();
    await expectSaved(db, doc.id, { summary: REWRITE });
    expect(JSON.stringify((await stored(db, doc.id)).data)).not.toContain("97%");
  });

  test("approving a refine in Copilot brings the updated CV back into view", async ({ page, db, e2eUser }) => {
    await stubRefine(page);
    const doc = await addCv(db, e2eUser.id);
    await openStudioWithCopilot(page);
    await ask(page, "Refine my CV");
    await useStudioCv(page);
    await expect(page).toHaveURL(/\/app\/studio\/refine$/);
    await thread(page).getByRole("button", { name: "Apply 1 change" }).click();
    await approval(page).getByRole("button", { name: "Approve and update Studio" }).click();
    await expect(page).toHaveURL(/\/app\/studio$/);
    await expect(paper(page).locator(".cv-changed")).toHaveText(REWRITE);
    await expect(paper(page).locator(".cv-changed")).toBeInViewport();
    await expectSaved(db, doc.id, { summary: REWRITE });
    await expect(paper(page).locator(".cv-changed")).toHaveCount(0);
  });

  for (const name of ["Aurora", "Noir", "Meridian", "Vertex", "Slate", "Ivory"]) {
    test(`applying a review from Copilot brings the change into view and marks it on ${name}`, async ({ page, db, e2eUser }, info) => {
      const bullet = "Built reliable Java payment services for clients.";
      const reworded = "Built payment services for clients using reliable Java.";
      const last = sampleCV.projects.length - 1;
      const long = { ...cv, projects: sampleCV.projects.map((p, i) => i === last ? { ...p, highlights: [...p.highlights, bullet] } : p) };
      await page.route("**/api/occ/advise", route => route.fulfill({ json: { advice: { summary: "Review fixture", nextSteps: [], disclaimer: "Verify.",
        recommendations: [{ requirement: "Clarity", assessment: "supported", cvEvidence: bullet, sampleWording: reworded, suggestion: "Rephrase.", question: null }] } } }));
      await addCv(db, e2eUser.id, long);
      await page.setViewportSize({ width: 1600, height: 760 });
      await openStudioWithCopilot(page);
      await template(page, name).click();
      await ask(page, "Review my CV");
      await useStudioCv(page);
      await expect(page.getByRole("region", { name: "CV review from Copilot" })).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, 0));
      await thread(page).getByRole("button", { name: "Apply to my CV", exact: true }).click();
      await approval(page).getByRole("button", { name: "Approve and update Studio" }).click();
      const mark = paper(page).locator(".cv-changed");
      await expect(mark).toHaveCount(1);
      await expect(mark).toContainText(reworded);
      await expect(mark).toBeInViewport({ ratio: 1 });
      if (name === "Aurora" || name === "Noir") await info.attach(`change-marked-${name}`, { body: await page.screenshot(), contentType: "image/png" });
      await expect(mark).toHaveCount(0);
      await expect(composer(page)).toBeVisible();
    });
  }

  test("an approval survives moving between screens, and the change is marked when the CV is opened", async ({ page, db, e2eUser }) => {
    await stubReview(page);
    const doc = await addCv(db, e2eUser.id);
    await openStudioWithCopilot(page);
    await ask(page, "Review my CV");
    await useStudioCv(page);
    await thread(page).getByRole("button", { name: "Apply to my CV", exact: true }).click();
    for (const tab of ["Interview", "Simulate"]) {
      await tools(page).getByRole("link", { name: tab }).click();
      await expect(page).toHaveURL(new RegExp(`${tab.toLowerCase()}$`));
      await expect(approval(page)).toContainText(REWRITE);
    }
    await approval(page).getByRole("button", { name: "Approve and update Studio" }).click();
    await expectSaved(db, doc.id, { summary: REWRITE });
    await expect(page).toHaveURL(/simulate$/);
    await tools(page).getByRole("link", { name: "Edit" }).click();
    await expect(paper(page).locator(".cv-changed")).toHaveText(REWRITE);
  });

  test("opening a different CV still cancels an approval for the old one", async ({ page, db, e2eUser }) => {
    await stubReview(page);
    const other = await db.document.create({ data: { userId: e2eUser.id, title: "Other CV", template: "aurora", data: JSON.parse(JSON.stringify({ ...sampleCV, basics: { ...sampleCV.basics, summary: "The other CV." } })) } });
    const doc = await addCv(db, e2eUser.id);
    await openStudioWithCopilot(page);
    await ask(page, "Review my CV");
    await useStudioCv(page);
    await thread(page).getByRole("button", { name: "Apply to my CV", exact: true }).click();
    await expect(approval(page)).toBeVisible();
    await menu(page).getByRole("link", { name: "Version library", exact: true }).click();
    await page.getByRole("article").filter({ hasText: "Other CV" }).getByRole("button", { name: "Open in Studio" }).click();
    await expect(paper(page)).toContainText("The other CV.");
    await expect(approval(page)).toHaveCount(0);
    await expectSaved(db, doc.id, { summary: ORIGINAL });
    await expectSaved(db, other.id, { summary: "The other CV." });
  });

  test("a Copilot review opens in Studio and applies there", async ({ page, db, e2eUser }, info) => {
    await stubReview(page);
    const doc = await addCv(db, e2eUser.id);
    await openStudioWithCopilot(page);
    await tools(page).getByRole("link", { name: "Refine" }).click();
    await ask(page, "Review my CV");
    await useStudioCv(page);
    await expect(page).toHaveURL(/\/app\/studio$/);
    const result = page.getByRole("region", { name: "CV review from Copilot" });
    await expect(result).toContainText("CV review from Copilot · 1 suggestion");
    // One line: the CV itself is what the user sees.
    await expect(result.getByText("Review fixture")).toHaveCount(0);
    expect((await result.boundingBox())!.height).toBeLessThan(70);
    await result.getByRole("button", { name: "Show" }).click();
    await expect(result).toContainText("Review fixture");
    await info.attach("review-in-studio", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await result.getByRole("button", { name: "Apply to my CV", exact: true }).click();
    await expect(result.getByText("✓ Applied to your active CV")).toBeVisible();
    await expectSaved(db, doc.id, { summary: REWRITE });
    await result.getByRole("button", { name: "Dismiss" }).click();
    await expect(result).toHaveCount(0);
  });

  test("a Copilot simulation opens as the Studio benchmark after one paid run", async ({ page, db, e2eUser }, info) => {
    let runs = 0;
    await page.route("**/api/ai/simulate", route => {
      runs++;
      return route.fulfill({ json: { ok: true, raw: JSON.stringify({ ...sampleCV, basics: { ...sampleCV.basics, title: "Ideal Backend Engineer" } }) } });
    });
    await addCv(db, e2eUser.id);
    await openStudioWithCopilot(page);
    await setStudioJob(page);
    await ask(page, "Simulate fit");
    await useStudioCv(page);
    await confirmJob(page);
    // Career sees free keyword coverage first; the full simulation is a separate, explicit step.
    await expect(page).toHaveURL(/\/app\/studio$/);
    await thread(page).getByRole("button", { name: "Run full simulation" }).click();
    await expect(page).toHaveURL(/\/app\/studio\/simulate$/);
    await expect(page.getByRole("heading", { name: "Biggest wins" })).toBeVisible();
    await expect(page.getByText(/Ideal CV for Ideal Backend Engineer/)).toBeVisible();
    await info.attach("simulation-in-studio", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    expect(runs).toBe(1);
  });

  test("a Copilot interview is mirrored in Studio, and Studio can take it over", async ({ page, db, e2eUser }) => {
    const question = { question: "How do you keep payment services reliable?", focus: "Reliability", answerStarters: ["Name one incident.", "Explain the outcome."] };
    await page.route("**/api/occ/interview", route => {
      const body = route.request().postDataJSON();
      return route.fulfill({ json: body.mode === "question" ? { question: { ...question, question: body.turnIndex ? "What would you do next?" : question.question } }
        : { feedback: { strength: "Clear example.", improvement: "Add the result.", example: null, betterWording: null, whyBetter: null, wordingStatus: "none", followUp: "What changed?" } } });
    });
    await addCv(db, e2eUser.id);
    await openStudioWithCopilot(page);
    await setStudioJob(page);
    // Practice can start without any document; attach the Studio job so both sides use the same one.
    await copilot(page).getByRole("button", { name: "Studio JD" }).click();
    await page.getByRole("group", { name: "Job attachment" }).getByRole("button", { name: "Approve and update Studio" }).click();
    await ask(page, "Practise an interview");
    await expect(page).toHaveURL(/\/app\/studio\/interview$/);
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { name: question.question })).toBeVisible();
    await ask(page, "I added retries and alerts, and incidents dropped by half.");
    await expect(main.getByText("Add the result.")).toBeVisible();
    await tools(page).getByRole("link", { name: "Edit" }).click();
    await tools(page).getByRole("link", { name: "Interview" }).click();
    await main.getByRole("button", { name: "Next question" }).click();
    await expect(main.getByRole("heading", { name: "What would you do next?" })).toBeVisible();
  });

  test("a Copilot cover letter opens on its page, but never replaces one the user edited", async ({ page, db, e2eUser }) => {
    let runs = 0;
    await page.route("**/api/ai/cover-letter", route => {
      runs++;
      return route.fulfill({ json: { ok: true, raw: JSON.stringify({ meta: { role: "Backend Engineer", company: "Example" }, opening: `Opening ${runs}.`, body: ["I build services."], closing: "Thank you.", signoff: "Regards," }) } });
    });
    await addCv(db, e2eUser.id);
    await openStudioWithCopilot(page);
    await setStudioJob(page);
    await ask(page, "Draft a cover letter");
    await useStudioCv(page);
    await confirmJob(page);
    await expect(page).toHaveURL(/\/app\/cover-letter$/);
    const opening = page.getByRole("main").getByRole("textbox", { name: "Opening", exact: true });
    await expect(opening).toHaveValue("Opening 1.");
    await opening.fill("My own opening.");
    await ask(page, "Draft a cover letter");
    await expect(thread(page).getByText(/already has a letter you edited/)).toBeVisible();
    await expect(opening).toHaveValue("My own opening.");
  });

  test("a finished run never pulls the user off a screen they moved to", async ({ page, db, e2eUser }) => {
    await stubRefine(page, 2500);
    await addCv(db, e2eUser.id);
    await openStudioWithCopilot(page);
    await ask(page, "Refine my CV");
    await useStudioCv(page);
    await expect(thread(page).getByText(/Preparing suggested edits/)).toBeVisible();
    await menu(page).getByRole("link", { name: "Version library", exact: true }).click();
    const link = thread(page).getByRole("button", { name: "View in CV Studio · Refine" });
    await expect(link).toBeVisible();
    await expect(page).toHaveURL(/\/app\/library$/);
    await link.click();
    await expect(page.getByRole("heading", { name: "1 change proposed" })).toBeVisible();
  });

  test("results for a different CV stay in the chat", async ({ page, db, e2eUser }) => {
    await stubRefine(page);
    const doc = await addCv(db, e2eUser.id);
    await openStudioWithCopilot(page);
    await page.getByRole("button", { name: "Tools and attachments" }).click();
    await page.getByRole("menuitem", { name: "Upload CV" }).click();
    await page.getByPlaceholder("…or paste your CV text").fill(`Jane Example\nSoftware Engineer\nSummary\n${ORIGINAL}\nWork Experience\nSoftware Engineer at Example Ltd\nSkills: Java and SQL`);
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await ask(page, "Refine my CV");
    const choice = page.getByRole("button", { name: "Use chat CV" });
    await expect(choice.or(thread(page).getByRole("button", { name: /^Apply \d/ }))).toBeVisible();
    if (await choice.isVisible()) await choice.click();
    await expect(thread(page).getByRole("button", { name: /^Apply \d/ })).toBeVisible();
    await expect(page).toHaveURL(/\/app\/studio$/);
    await tools(page).getByRole("link", { name: "Refine" }).click();
    await expect(page.getByRole("heading", { name: /proposed$/ })).toHaveCount(0);
    await expectSaved(db, doc.id, { summary: ORIGINAL });
  });

  test("comparing plans keeps the chat and returns to the screen it was opened from", async ({ page, db }, info) => {
    test.setTimeout(60_000);
    await withDemoAccount(page, db, "free", async user => {
      await addCv(db, user.id);
      await openStudioWithCopilot(page);
      await expect(page.getByTitle(/Copilot replies left/)).toHaveCount(1);
      for (const [tab, url] of [["Edit", /\/app\/studio$/], ["Refine", /\/app\/studio\/refine$/], ["Simulate", /\/app\/studio\/simulate$/]] as const) {
        await tools(page).getByRole("link", { name: tab, exact: true }).click();
        await expect(page).toHaveURL(url);
        await ask(page, "Draft a cover letter");
        await thread(page).getByRole("link", { name: "Compare plans" }).last().click();
        await expect(page.getByRole("region", { name: "Pricing" })).toBeVisible();
        await expect(copilot(page)).toBeVisible();
        const plans = page.getByRole("region", { name: "Pricing" }).locator(".lp-plan");
        await expect(plans).toHaveCount(3);
        for (const card of await plans.all()) await expect(card).toHaveCSS("opacity", "1");
        const [first, second] = [await plans.nth(0).boundingBox(), await plans.nth(1).boundingBox()];
        expect(second!.y).toBe(first!.y);
        await expect(plans.first().getByText("Your current plan")).toBeInViewport();
        if (tab === "Edit") await info.attach("compare-plans", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
        await page.getByRole("link", { name: `← Back to CV Studio · ${tab}` }).click();
        await expect(page).toHaveURL(url);
        await expect(thread(page).getByText("Draft a cover letter", { exact: true }).first()).toBeVisible();
      }
      // The public pricing page also leads back to where the user was, not to Home.
      await page.goto("/pricing");
      await page.getByRole("link", { name: "← Back to Orire" }).click();
      await expect(page).toHaveURL(/\/app\/studio\/simulate$/);
    });
  });

  test("a signed-out visitor still returns from pricing to the home page", async ({ page }) => {
    await page.context().clearCookies();
    await page.goto("/pricing");
    await expect(page.getByRole("link", { name: "← Back to Orire" })).toHaveAttribute("href", "/");
  });

  test("chats have distinct titles and keep their message times", async ({ page, db, e2eUser }, info) => {
    test.setTimeout(60_000);
    await stubReview(page);
    await addCv(db, e2eUser.id);
    await open(page, "/app/copilot");
    const chats = page.getByRole("navigation", { name: "Copilot" }).getByRole("listitem");
    for (let i = 0; i < 2; i++) {
      await ask(page, "Review my CV");
      await useStudioCv(page);
      await expect(thread(page).getByRole("button", { name: "Apply to my CV", exact: true })).toBeVisible();
      await expect.poll(() => db.occConversation.count({ where: { userId: e2eUser.id } })).toBe(i + 1);
      await page.getByRole("button", { name: "New chat" }).click();
    }
    const titles = (await db.occConversation.findMany({ where: { userId: e2eUser.id }, orderBy: { createdAt: "asc" } })).map(c => c.title);
    expect(titles).toEqual(["Review my CV", "Review my CV (2)"]);
    // An older chat shows its day, and its messages show when they were sent rather than when they are read.
    const first = await db.occConversation.findFirstOrThrow({ where: { userId: e2eUser.id, title: "Review my CV" } });
    const sent = new Date(Date.now() - 3 * 86_400_000);
    await db.occMessage.updateMany({ where: { conversationId: first.id }, data: { createdAt: sent } });
    await page.reload();
    await expect(chats.filter({ hasText: "Review my CV (2)" }).locator("time")).toHaveText(/\d/);
    const numbered = page.getByRole("button", { name: "Review my CV (2)", exact: true });
    expect(await numbered.evaluate(e => e.scrollHeight <= e.clientHeight && e.scrollWidth <= e.clientWidth)).toBe(true);
    await page.getByRole("button", { name: "Review my CV", exact: true }).click();
    const time = thread(page).locator("time").first();
    await expect(time).toHaveAttribute("datetime", sent.toISOString());
    await expect(thread(page).getByText("Today", { exact: true })).toBeVisible();
    await info.attach("chat-times", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
  });

  const roleCv = { ...cv, experience: [{ id: "fabrikam", company: "Fabrikam", role: "Engineer", location: "United Kingdom", startDate: "2021", endDate: "2023", current: false, highlights: ["Built reports."] }] };
  const savedRole = async (db: PrismaClient, id: string) =>
    ((await db.document.findUniqueOrThrow({ where: { id } })).data as unknown as typeof roleCv).experience[0];

  test("a role's location can be edited on the CV in every template design", async ({ page, db, e2eUser }, info) => {
    test.setTimeout(60_000);
    const doc = await addCv(db, e2eUser.id, roleCv);
    await open(page);
    await page.getByRole("switch", { name: "Live edit" }).click();
    let shown = "United Kingdom";
    // One template per separate layout; the rest share Slate's.
    for (const [name, next] of [["Aurora", "Porto"], ["Noir", "Lisbon"], ["Meridian", "Madrid"], ["Vertex", "Berlin"], ["Slate", "Remote, UK"]]) {
      await template(page, name).click();
      const place = paper(page).locator('[data-ph="Location"]');
      await expect(place).toHaveText(shown);
      await place.fill(next);
      await place.blur();
      await expect(paper(page)).toContainText(`Fabrikam${name === "Meridian" ? "," : " ·"} ${next}`);
      await expect.poll(async () => (await savedRole(db, doc.id)).location).toBe(next);
      shown = next;
    }
    await template(page, "Aurora").click();
    await page.waitForTimeout(1500);
    await info.attach("location-on-cv", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.reload();
    await expect(paper(page)).toContainText("Fabrikam · Remote, UK");
  });

  test("a role's location and current job are edited in Details, and an empty location stays out of exports", async ({ page, db, e2eUser }, info) => {
    const doc = await addCv(db, e2eUser.id, roleCv);
    await open(page);
    const details = page.locator(".v4-studio-side");
    await details.getByLabel("Location").fill("Lyon, France");
    await expect(paper(page)).toContainText("Fabrikam · Lyon, France");
    await details.getByLabel("I work here now").check();
    await expect(details.getByLabel("End")).toBeDisabled();
    await expect(paper(page)).toContainText("2021 to Present");
    await expect.poll(() => savedRole(db, doc.id)).toMatchObject({ location: "Lyon, France", current: true, endDate: "2023" });
    await page.waitForTimeout(1500);
    await info.attach("location-details", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await details.getByLabel("I work here now").uncheck();
    await expect(details.getByLabel("End")).toHaveValue("2023");

    await details.getByLabel("Location").fill("");
    await page.getByRole("switch", { name: "Live edit" }).click();
    const prompt = page.locator('[data-ph="Location"]');
    await expect(prompt).toBeVisible();
    await expect.poll(async () => (await savedRole(db, doc.id)).location).toBe("");
    // Live edit stays on, but the prompt belongs to the editing paper only.
    await menu(page).getByRole("link", { name: "Export", exact: true }).click();
    await expect(page.locator("#cv-paper")).toContainText("Fabrikam");
    await expect(prompt.filter({ visible: true })).toHaveCount(0);
    await menu(page).getByRole("link", { name: "CV Studio", exact: true }).click();
    await prompt.fill("Leeds");
    await prompt.blur();
    await expect(paper(page)).toContainText("Fabrikam · Leeds");
    await expect.poll(async () => (await savedRole(db, doc.id)).location).toBe("Leeds");
  });

  test("a role's location can be edited on a phone", async ({ page, db, e2eUser }, info) => {
    const doc = await addCv(db, e2eUser.id, roleCv);
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    await page.getByRole("button", { name: /^Experience/ }).click();
    const details = page.getByRole("dialog", { name: "Edit Experience" });
    await details.getByLabel("Location").fill("Lyon, France");
    await expect(paper(page)).toContainText("Fabrikam · Lyon, France");
    await expect.poll(async () => (await savedRole(db, doc.id)).location).toBe("Lyon, France");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await info.attach("location-phone", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
  });

  test("every field of a CV can be edited in Details, and long text is never cut off", async ({ page, db, e2eUser }, info) => {
    test.setTimeout(60_000);
    const doc = await addCv(db, e2eUser.id, fullCv);
    await open(page);
    const details = page.locator(".v4-studio-side");
    const values = new Set<string>();
    for (const section of ["Contact", "Summary", "Experience", "Education", "Skills", "Projects", "Certifications"]) {
      await details.getByRole("combobox", { name: "Section" }).selectOption(section);
      await expect(details.locator(".v4-cvb-form")).toBeVisible();
      for (const field of await details.locator(".v4-cvb-form").locator("input:not([type=checkbox]), textarea").all()) values.add(await field.inputValue());
      for (const skill of await details.locator(".v4-cvb-skills li").all()) values.add(((await skill.textContent()) ?? "").replace("×", ""));
      expect(await details.locator("textarea").evaluateAll(all => all.every(t => t.scrollHeight <= t.clientHeight + 1)), section).toBe(true);
      await info.attach(`details-${section.toLowerCase()}`, { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    }
    const texts: string[] = [];
    JSON.stringify({ ...fullCv, order: [] }, (key, value) => { if (key !== "id" && typeof value === "string") texts.push(value); return value; });
    expect(texts.filter(text => !values.has(text))).toEqual([]);

    // A change made in the forms reaches the page and the saved CV.
    await details.getByRole("combobox", { name: "Section" }).selectOption("Skills");
    await details.getByRole("button", { name: "Remove Kotlin" }).click();
    await details.getByRole("textbox", { name: "Add skills to Languages" }).fill("Go, Rust");
    await details.getByRole("button", { name: "Add", exact: true }).click();
    await details.getByRole("combobox", { name: "Section" }).selectOption("Contact");
    await details.getByLabel("Phone").fill("+351 900 000 000");
    await expect(paper(page)).toContainText("+351 900 000 000");
    await expect.poll(async () => {
      const data = (await stored(db, doc.id)).data as unknown as typeof fullCv;
      return [data.skills[0].items, data.basics.phone];
    }).toEqual([["Go", "Rust"], "+351 900 000 000"]);
  });

  test("clicking a value on the CV opens its field, in every template design", async ({ page, db, e2eUser }, info) => {
    test.setTimeout(120_000);
    await addCv(db, e2eUser.id, fullCv);
    await open(page);
    const details = page.locator(".v4-studio-side");
    const picks: [text: string, section: string, label: string | RegExp][] = [
      ["Lyon, France", "Contact", "City and country"], ["ada@example.test", "Contact", "Email"], ["+351 911 111 111", "Contact", "Phone"], ["Portfolio", "Contact", "Address"],
      ["2019 to 2021", "Experience", "Start"], ["Distributed systems", "Education", "Subject"], ["2012 to 2016", "Education", "Start"], [DETAILS_TEXT, "Education", "Details"],
      ["Maintainer", "Projects", "Your role"], ["github.com/ada/ledger", "Projects", "Link"], ["2022 to 2023", "Projects", "Start"],
      [CERTIFICATE, "Certifications", "Name"], ["2024", "Certifications", "Date"],
    ];
    // Off, the CV is plain text and its links are links.
    await expect(paper(page).getByRole("button", { name: "Lyon, France" })).toHaveCount(0);
    await expect(paper(page).getByRole("link", { name: "Portfolio" })).toBeVisible();
    await page.getByRole("switch", { name: "Live edit" }).click();
    for (const name of ["Aurora", "Noir", "Meridian", "Vertex", "Slate"]) {
      await template(page, name).click();
      for (const [text, section, label] of picks) {
        await paper(page).getByRole("button", { name: text, exact: true }).click();
        await expect(details.getByRole("combobox", { name: "Section" }).locator("option:checked"), `${name}: ${text}`).toHaveText(section);
        await expect(details.getByRole("textbox", { name: label }), `${name}: ${text}`).toBeFocused();
      }
      await paper(page).getByRole("button", { name: /Kotlin/ }).click();
      await expect(details.getByRole("textbox", { name: "Add skills to Languages" }), name).toBeFocused();
    }
    // The same value again, from the Coach tab and by keyboard.
    await details.getByRole("tab", { name: "Coach" }).click();
    await paper(page).getByRole("button", { name: "2019 to 2021", exact: true }).press("Enter");
    await expect(details.getByRole("textbox", { name: "Start" })).toBeFocused();
    await expect(paper(page).locator(".is-picked")).toHaveText("2019 to 2021");
    await info.attach("click-to-edit", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await details.getByRole("textbox", { name: "Company" }).focus();
    await expect(paper(page).locator(".is-picked")).toHaveCount(0);
    await expect(page).toHaveURL(/\/app\/studio$/);
    // Live edit stays on, but the Export page shows the CV as it will print.
    await menu(page).getByRole("link", { name: "Export", exact: true }).click();
    await expect(page.locator("#cv-paper").getByRole("link", { name: "Portfolio" })).toBeVisible();
    await expect(page.locator("#cv-paper").getByRole("button", { name: "Lyon, France" })).toHaveCount(0);
  });

  test("on a phone, tapping the CV opens that part in a sheet", async ({ page, db, e2eUser }, info) => {
    const doc = await addCv(db, e2eUser.id, fullCv);
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    await expect(page.getByRole("heading", { name: "Edit a section" })).toBeAttached();
    await info.attach("phone-sections", { body: await page.screenshot({ animations: "disabled", fullPage: true }), contentType: "image/png" });
    const sheet = page.getByRole("dialog", { name: /^Edit / });

    await paper(page).getByRole("button", { name: "2019 to 2021", exact: true }).click();
    await expect(sheet).toHaveAccessibleName("Edit Experience");
    await expect(sheet.getByRole("textbox", { name: "Start" })).toBeFocused();
    await sheet.getByRole("textbox", { name: "Start" }).fill("2018");
    await info.attach("phone-sheet", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await sheet.getByRole("button", { name: "Done", exact: true }).click();
    await expect(sheet).toHaveCount(0);
    await expect(paper(page)).toContainText("2018 to 2021");

    // Plain text opens its section too; nothing is typed on the page itself.
    await paper(page).getByText("Built the ledger.").click();
    await expect(sheet).toHaveAccessibleName("Edit Projects");
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(paper(page).locator("[contenteditable]")).toHaveCount(0);

    await page.getByRole("button", { name: /^Certifications/ }).click();
    await sheet.getByRole("button", { name: "+ Add another certification" }).click();
    await sheet.getByRole("button", { name: "Done", exact: true }).click();
    await expect(page.getByRole("button", { name: /^Certifications/ })).toContainText("1 certification");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expect.poll(async () => ((await stored(db, doc.id)).data as unknown as typeof fullCv).experience[0].startDate).toBe("2018");
  });

  test("on a phone the Studio tools work and a Copilot result is one tap away", async ({ page, db, e2eUser }, info) => {
    await stubRefine(page);
    await addCv(db, e2eUser.id);
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    await expect(paper(page)).toContainText(ORIGINAL);
    await page.getByRole("button", { name: "Copilot", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Career Copilot" })).toBeVisible();
    await ask(page, "Refine my CV");
    await useStudioCv(page);
    await page.getByRole("button", { name: "View in CV Studio · Refine" }).click();
    await expect(page.getByRole("dialog", { name: "Career Copilot" })).toBeHidden();
    await expect(page.getByRole("heading", { name: "1 change proposed" })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await info.attach("refine-phone", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
  });
});
