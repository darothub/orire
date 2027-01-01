import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { test, expect, signIn } from "./fixtures";
import { addSessionCookie } from "./session";
import { sampleCV } from "../src/lib/cv/sample";
import type { PrismaClient } from "@prisma/client";
import { CHAT_HISTORY_TURNS } from "../src/lib/occ/chat";
import { BULLET_COMPARISON } from "./bulletComparison";

function nextSave(page: Page) {
  return page.waitForResponse(response => response.url().endsWith("/api/occ/conversations")
    && response.request().method() === "POST" && response.ok(), { timeout: 10_000 });
}

/**
 * V4 Copilot and Interview browser regression against the isolated CI server.
 * Requires explicit public rollout mode and the independent OCC flag in CI.
 */
async function openCopilot(page: Page) {
  await page.goto("/app/copilot");
  // The consent banner mounts after hydration and can overlap the composer.
  const consent = page.getByRole("dialog", { name: "Cookie consent" });
  await consent.getByRole("button", { name: "Decline", exact: true }).click();
  await expect(consent).toBeHidden();
}

async function openContext(page: Page) {
  await page.getByRole("button", { name: "Tools and attachments" }).click();
  await page.getByRole("menuitem", { name: "Upload CV" }).click();
}

async function openJob(page: Page) {
  await page.getByRole("button", { name: "Tools and attachments" }).click();
  await page.getByRole("menuitem", { name: "Add job description" }).click();
}

test.describe("v4 Copilot", () => {
  test.skip(process.env.ORIRE_OCC_ENABLED !== "true" || process.env.ORIRE_V4_ROLLOUT_MODE !== "public", "Run with ORIRE_OCC_ENABLED=true");

  test.beforeEach(async ({ page, db, e2eUser }) => {
    await db.user.update({ where: { id: e2eUser.id }, data: { emailVerified: new Date() } });
    await db.entitlement.create({ data: { userId: e2eUser.id, plan: "career" } });
    await signIn(page);
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test("Cover Letter replaces sidebar Copilot, keeps the launcher, and edits the shared-context draft", async ({ page, db, e2eUser }, testInfo) => {
    test.setTimeout(60_000);
    const cv = { ...sampleCV, basics: { ...sampleCV.basics, fullName: "Cover Letter Candidate" } };
    const savedCv = await db.document.create({ data: {
      userId: e2eUser.id, title: "Current CV", template: "aurora", data: JSON.parse(JSON.stringify(cv)),
    } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: savedCv.id } });
    const job = "Backend engineer experienced with Java and Kotlin.";
    const opening = "My experience is grounded in the CV.";
    let calls = 0;
    await page.route("**/api/ai/cover-letter", async route => {
      calls++;
      expect(route.request().headers()["x-orire-actor"]).toBe(e2eUser.id);
      expect(route.request().postDataJSON()).toMatchObject({ cv: { basics: { fullName: cv.basics.fullName } }, jobDescription: job, tone: "confident" });
      await route.fulfill({ json: calls === 1
        ? { ok: true, raw: JSON.stringify({ meta: { role: "Backend Engineer", company: "Example" }, opening, body: ["I build reliable services."], closing: "Thank you.", signoff: "Regards," }) }
        : { ok: false, error: { message: "Please retry generation." } } });
    });
    await page.goto("/app");
    const consent = page.getByRole("dialog", { name: "Cookie consent" });
    await consent.getByRole("button", { name: "Decline", exact: true }).click();
    await expect(consent).toBeHidden();
    const menu = page.getByRole("navigation", { name: "Orire", exact: true });
    const coverLink = menu.getByRole("link", { name: "Cover Letter", exact: true });
    const launcher = page.getByRole("button", { name: "Copilot", exact: true });
    await expect(menu.getByRole("link", { name: "Copilot", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Orire home", exact: true })).toHaveText("Orire");
    await expect(launcher).toBeVisible();
    await coverLink.click();
    await expect(page).toHaveURL(/\/app\/cover-letter$/);
    await expect(coverLink).toHaveAttribute("aria-current", "page");
    await expect(page.getByText("Current CV: Cover Letter Candidate", { exact: true })).toBeVisible();
    const generate = page.getByRole("button", { name: "Generate cover letter" });
    await expect(generate).toBeDisabled();
    await page.getByRole("textbox", { name: "Job description" }).fill(job);
    await page.getByLabel("Tone", { exact: true }).selectOption("confident");
    await expect(generate).toBeEnabled();
    await generate.click();
    await expect(page.getByRole("textbox", { name: "Opening", exact: true })).toHaveValue(opening);
    await expect(page.locator("#cl-paper")).toContainText("Cover Letter Candidate");
    const revised = "An edited opening for my application.";
    await page.getByRole("textbox", { name: "Opening", exact: true }).fill(revised);
    await expect(page.locator("#cl-paper")).toContainText(revised);
    await expect(page.locator("#cl-paper")).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(page.locator("#cl-paper .cl-body")).toHaveCSS("color", "rgb(26, 29, 36)");
    await page.evaluate(() => window.scrollTo(0, 0));
    await testInfo.attach("cover-letter-desktop", { body: await page.screenshot({ animations: "disabled", fullPage: true }), contentType: "image/png" });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await testInfo.attach("cover-letter-mobile", { body: await page.screenshot({ animations: "disabled", fullPage: true }), contentType: "image/png" });
    const views = page.getByRole("group", { name: "Letter view" });
    await views.getByRole("button", { name: "Preview" }).click();
    await expect(page.locator("#cl-paper")).toBeVisible();
    await expect(page.locator("#cl-paper")).toContainText(revised);
    await views.getByRole("button", { name: "Edit" }).click();
    await expect(page.getByRole("textbox", { name: "Opening", exact: true })).toHaveValue(revised);
    await page.getByRole("button", { name: "Edit brief" }).click();
    await expect(page.getByRole("textbox", { name: "Job description" })).toHaveValue(job);
    await page.getByRole("button", { name: "Hide brief" }).click();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("button", { name: "Regenerate letter" }).click();
    await page.getByRole("button", { name: "Replace draft" }).click();
    await expect(page.getByText("Please retry generation.", { exact: true })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Opening", exact: true })).toHaveValue(revised);
    expect(calls).toBe(2);

    await menu.getByRole("link", { name: "CV Studio", exact: true }).click();
    await page.getByRole("navigation", { name: "Studio tools" }).getByRole("link", { name: "Simulate", exact: true }).click();
    await expect(page.getByRole("textbox", { name: /Job description/ })).toHaveValue(job);
    await coverLink.click();
    await expect(page.getByRole("textbox", { name: "Opening", exact: true })).toHaveValue(revised);
    await launcher.click();
    await expect(page.getByRole("complementary", { name: "Career Copilot" })).toBeVisible();
    await page.getByRole("button", { name: "Close Copilot" }).click();
    await expect(page.locator("#cl-paper")).toContainText(revised);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(coverLink).toHaveAttribute("aria-current", "page");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download PDF" }).click();
    expect((await download).suggestedFilename()).toBe("Cover Letter Candidate-cover-letter.pdf");
  });

  test("Free plan can reach Cover Letter but cannot generate a letter", async ({ page, db, e2eUser }) => {
    await db.entitlement.deleteMany({ where: { userId: e2eUser.id } });
    await page.goto("/app/cover-letter");
    const consent = page.getByRole("dialog", { name: "Cookie consent" });
    await consent.getByRole("button", { name: "Decline", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Cover letters are included in Pro and Career" })).toBeVisible();
    await expect(page.getByRole("link", { name: "See plans" })).toHaveAttribute("href", "/app/plan");
    await expect(page.getByRole("button", { name: "Generate cover letter" })).toHaveCount(0);
  });

  test("Copilot stays mounted across dock, expansion, navigation and close", async ({ page }, testInfo) => {
    await openCopilot(page);
    const composer = page.getByRole("textbox", { name: "Message the Career Copilot" });
    await expect(page.getByRole("dialog", { name: "Career Copilot" })).toBeVisible();
    await composer.fill("Continue this draft later");
    await page.getByRole("button", { name: "Dock Copilot" }).click();
    await expect(page).toHaveURL(/\/app\/studio$/);
    const dock = page.getByRole("complementary", { name: "Career Copilot" });
    const launcher = page.getByRole("button", { name: "Copilot", exact: true });
    const menu = page.getByRole("navigation", { name: "Orire", exact: true });
    await expect(dock).toBeVisible();
    await expect(launcher).toHaveAttribute("aria-expanded", "true");
    await expect(composer).toHaveValue("Continue this draft later");
    await expect(menu.getByRole("link", { name: "CV Studio" })).toHaveAttribute("aria-current", "page");
    await testInfo.attach("standalone-copilot-docked-studio", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    for (const [label, path] of [["Home", "/app"], ["Version library", "/app/library"], ["Export", "/app/export"]]) {
      await menu.getByRole("link", { name: label, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(path + "$"));
      await expect(dock).toBeVisible();
      await expect(composer).toHaveValue("Continue this draft later");
    }
    await page.getByRole("button", { name: "Expand Copilot" }).click();
    await expect(page.getByRole("dialog", { name: "Career Copilot" })).toBeVisible();
    await expect(page).toHaveURL(/\/app\/export$/);
    await testInfo.attach("standalone-copilot-expanded", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.getByRole("button", { name: "Close Copilot" }).click();
    await expect(composer).toBeHidden();
    await expect(launcher).toBeFocused();
    await launcher.click();
    await expect(composer).toHaveValue("Continue this draft later");
    await expect(dock).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole("dialog", { name: "Career Copilot" })).toBeVisible();
    await expect(composer).toHaveValue("Continue this draft later");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await testInfo.attach("standalone-copilot-mobile", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.getByRole("button", { name: "Close Copilot" }).click();
    await expect(launcher).toBeFocused();
    await expect(page).toHaveURL(/\/app\/export$/);
  });

  test("Studio and Copilot keep separate PDF render targets when both are mounted", async ({ page, db, e2eUser }) => {
    const document = await db.document.create({ data: {
      userId: e2eUser.id, title: "Studio CV", data: JSON.parse(JSON.stringify(sampleCV)),
    } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: document.id } });
    await openCopilot(page);
    await openContext(page);
    await page.getByPlaceholder("…or paste your CV text").fill("Jane Example\nSoftware Engineer\nWork Experience\nSoftware Engineer at Example Ltd\nSkills: Java and SQL");
    await page.getByRole("button", { name: "Done", exact: true }).click();
    const copilotPaper = page.locator("#copilot-cv-paper");
    await expect(copilotPaper).toContainText("Jane Example");
    await page.getByRole("button", { name: "Dock Copilot" }).click();
    await page.getByRole("navigation", { name: "Orire", exact: true }).getByRole("link", { name: "Export", exact: true }).click();
    const studioPaper = page.locator("#cv-paper");
    await expect(studioPaper).toHaveCount(1);
    await expect(copilotPaper).toHaveCount(1);
    await expect(studioPaper).toContainText(sampleCV.basics.fullName);
    await expect(copilotPaper).toContainText("Jane Example");
    await expect(studioPaper).not.toContainText("Jane Example");
  });

  test("Studio and Copilot read and update the very same saved CV", async ({ page, db, e2eUser }, testInfo) => {
    const cv = { ...sampleCV, basics: { ...sampleCV.basics, summary: "Original Studio summary for shared CV" } };
    const doc = await db.document.create({ data: {
      userId: e2eUser.id, title: "Shared Studio CV", template: "aurora", data: JSON.parse(JSON.stringify(cv)),
    } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    // Start in Studio to observe cloud hydration, then open the full Copilot.
    await page.goto("/app/studio");
    await page.getByRole("dialog", { name: "Cookie consent" }).getByRole("button", { name: "Decline", exact: true }).click();
    await expect(page.getByRole("region", { name: "CV preview", exact: true })).toContainText(cv.basics.summary);
    const liveEdit = page.getByRole("switch", { name: "Live edit" });
    await liveEdit.click();
    await expect(liveEdit).toHaveAttribute("aria-checked", "true");
    await page.getByRole("button", { name: "Copilot", exact: true }).click();
    await page.getByRole("button", { name: "Expand Copilot" }).click();
    const useStudio = async () => {
      await page.getByRole("button", { name: "Tools and attachments" }).click();
      await page.getByRole("menuitem", { name: "Use saved Studio CV" }).click();
    };
    await useStudio();
    const preview = page.getByRole("complementary", { name: "Working CV preview" });
    await expect(preview).toContainText("Shared Studio CV");
    await expect(preview).toContainText("Saved CV");
    await expect(page.locator("#copilot-cv-paper")).toContainText(cv.basics.summary);
    await expect(preview.locator("[contenteditable=true]")).toHaveCount(0);
    await expect(page.locator("#copilot-cv-paper [contenteditable=true]")).toHaveCount(0);
    await preview.getByRole("button", { name: "Edit", exact: true }).click();
    const summary = preview.getByRole("textbox", { name: "Professional summary", exact: true });
    const updated = "Updated in Copilot without duplicating the Studio CV.";
    await summary.fill(updated);
    await summary.blur();
    await expect(preview).toContainText("Unsaved changes");
    await testInfo.attach("shared-cv-update-desktop", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(preview.getByRole("button", { name: "Update saved CV" })).toBeInViewport();
    await testInfo.attach("shared-cv-update-mobile", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await preview.getByRole("button", { name: "Update saved CV" }).click();
    await expect(preview).toContainText("Saved CV");
    await expect.poll(async () => (await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data).toMatchObject({ basics: { summary: updated } });
    expect(await db.document.count({ where: { userId: e2eUser.id } })).toBe(1);
    await preview.getByRole("button", { name: "Studio →" }).click();
    await expect(page.getByRole("complementary", { name: "Career Copilot" })).toBeVisible();
    await expect(page.getByRole("region", { name: "CV preview", exact: true })).toContainText(updated);
    await page.getByRole("button", { name: "Close Copilot" }).click();
    await page.getByRole("group", { name: "Template" }).getByRole("button", { name: "Noir", exact: true }).click();
    await expect.poll(async () => (await db.document.findUniqueOrThrow({ where: { id: doc.id } })).template).toBe("noir");
    await page.getByRole("button", { name: "Copilot", exact: true }).click();
    await page.getByRole("button", { name: "Expand Copilot" }).click();
    await useStudio();
    await expect(preview).toContainText("Saved CV");
    await expect(page.locator("#copilot-cv-paper")).toContainText(updated);
    await expect(page.locator("#copilot-cv-paper .nr-summary")).toContainText(updated);
    const latest = await db.document.findUniqueOrThrow({ where: { id: doc.id } });
    expect(latest.template).toBe("noir");
    expect(await db.document.count({ where: { userId: e2eUser.id } })).toBe(1);
    expect((await db.user.findUniqueOrThrow({ where: { id: e2eUser.id } })).activeDocumentId).toBe(doc.id);
  });

  test("conversational undo restores removed experience bullets and redo survives a refresh", async ({ page, db, e2eUser }, testInfo) => {
    test.setTimeout(60_000);
    const { updateCvResource } = await import("../src/modules/documents/infrastructure/sharedCv");
    const doc = await db.document.create({ data: {
      userId: e2eUser.id, title: "Active CV", template: "aurora", data: JSON.parse(JSON.stringify(sampleCV)),
    } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    const removed = sampleCV.experience[0].highlights[2];
    const reduced = { ...sampleCV, experience: sampleCV.experience.map((e, i) => i ? e : { ...e, highlights: e.highlights.slice(0, 2) }) };
    const edited = await updateCvResource(e2eUser.id, { id: doc.id, updatedAt: doc.updatedAt.toISOString() }, { data: reduced, template: "aurora" });
    if (!edited.ok) throw new Error("Could not save edited experience");
    const revision = await db.documentRevision.findFirstOrThrow({ where: { documentId: doc.id } });
    let aiCalls = 0;
    await page.route("**/api/occ/chat", route => { aiCalls++; return route.fulfill({ json: { intent: null, reply: "Unexpected AI request" } }); });
    await page.goto("/app/studio");
    await page.getByRole("dialog", { name: "Cookie consent" }).getByRole("button", { name: "Decline", exact: true }).click();
    const paper = page.getByRole("region", { name: "CV preview", exact: true });
    await expect(paper).toContainText(sampleCV.basics.summary);
    await expect(paper).not.toContainText(removed);
    const panel = page.getByRole("complementary", { name: "Career Copilot" });
    const input = panel.getByRole("textbox", { name: "Message the Career Copilot" });
    const ask = async (message: string) => {
      await input.fill(message);
      await input.press("Enter");
    };
    const linkStudio = async () => {
      await page.getByRole("button", { name: "Copilot", exact: true }).click();
      await ask("Read my summary");
      await panel.getByRole("button", { name: "Use active Studio CV" }).click();
      await expect(panel.getByRole("log").getByText(sampleCV.basics.summary, { exact: true })).toBeVisible();
    };
    await linkStudio();
    const approval = panel.getByRole("region", { name: "Confirm CV changes" });
    await ask("Revert the changes you just made");
    await expect(approval).toContainText("Review undo of saved change");
    await expect(approval).toContainText(removed);
    await expect(paper).not.toContainText(removed);
    await testInfo.attach("revision-undo-desktop", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await approval.getByRole("button", { name: "Cancel" }).click();
    expect(await db.documentRevision.count({ where: { documentId: doc.id } })).toBe(1);
    await ask("Revert the changes you made to my Monzo experience on the CV");
    await expect(approval.getByRole("button", { name: "Approve undo" })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Use active Studio CV" })).toHaveCount(0);
    await approval.getByRole("button", { name: "Approve undo" }).click();
    await expect(paper).toContainText(removed);
    await expect(panel.getByText("Undid the last saved change to your CV.")).toBeVisible();
    const undone = await db.document.findUniqueOrThrow({ where: { id: doc.id } });
    expect(undone.data).toEqual(sampleCV);
    expect(await db.documentRevision.count({ where: { documentId: doc.id, operation: "undo", targetRevisionId: revision.id } })).toBe(1);
    await page.reload();
    await expect(paper).toContainText(removed);
    const headers = { "X-Orire-Actor": e2eUser.id };
    const redoUrl = "/api/v4/cv-resources?" + new URLSearchParams({ id: doc.id, version: undone.updatedAt.toISOString(), restore: "redo", active: "true" });
    const response = await page.request.get(redoUrl, { headers });
    expect(response.ok()).toBe(true);
    expect(await response.json()).toMatchObject({ ok: true, preview: { targetRevisionId: revision.id, after: { data: reduced } } });
    // The redo preview is read independently of the conversation, and no
    // pending approval survives a refresh.
    expect((await page.request.get(redoUrl, { headers: { "X-Orire-Actor": "other-account" } })).status()).toBe(403);
    // Reopen the linked CV in a fresh Copilot conversation.
    if (!await panel.isVisible()) await page.getByRole("button", { name: "Copilot", exact: true }).click();
    await ask("Read my summary");
    const useCv = panel.getByRole("button", { name: "Use active Studio CV" });
    const summaryMessage = panel.getByRole("log").getByText(sampleCV.basics.summary, { exact: true }).last();
    await expect(useCv.or(summaryMessage).first()).toBeVisible();
    if (await useCv.isVisible()) await useCv.click();
    await expect(summaryMessage).toBeVisible();
    await ask("Redo the last change");
    await expect(approval.getByRole("button", { name: "Approve redo" })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileApproval = page.getByRole("dialog", { name: "Career Copilot" }).getByRole("region", { name: "Confirm CV changes" });
    await expect(mobileApproval.getByRole("button", { name: "Approve redo" })).toBeVisible();
    await mobileApproval.getByRole("button", { name: "Approve redo" }).scrollIntoViewIfNeeded();
    await testInfo.attach("revision-redo-mobile", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await approval.getByRole("button", { name: "Approve redo" }).click();
    await expect(paper).not.toContainText(removed);
    await expect(panel.getByText("Redid the last saved change to your CV.")).toBeVisible();
    expect((await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data).toEqual(reduced);
    expect(aiCalls).toBe(0);
  });

  test("the menu opens over the page while Copilot is docked and keeps the saved preference", async ({ page }, testInfo) => {
    await page.goto("/app/library");
    const consent = page.getByRole("dialog", { name: "Cookie consent" });
    await consent.getByRole("button", { name: "Decline", exact: true }).click();
    await expect(consent).toBeHidden();
    const menu = page.getByRole("navigation", { name: "Orire", exact: true });
    const expand = page.getByRole("button", { name: "Expand menu", exact: true });
    const collapse = page.getByRole("button", { name: "Collapse menu", exact: true });
    const main = page.getByRole("main");
    const copilot = page.getByRole("complementary", { name: "Career Copilot" });
    await expect(collapse).toBeVisible();
    await page.getByRole("button", { name: "Copilot", exact: true }).click();
    await expect(copilot).toBeVisible();
    const before = await main.boundingBox();
    await testInfo.attach("menu-icons-docked", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });

    // Opens fully, on top, without moving the page or closing Copilot.
    await expand.click();
    await expect(collapse).toHaveAttribute("aria-expanded", "true");
    await expect.poll(async () => (await menu.boundingBox())!.width).toBeGreaterThan(200);
    expect(await main.boundingBox()).toEqual(before);
    await expect(copilot).toBeVisible();
    await menu.getByRole("link", { name: "Version library", exact: true }).click({ trial: true });
    await testInfo.attach("menu-over-docked", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    const axe = await new AxeBuilder({ page }).include(".v4-side").analyze();
    expect(axe.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target).join(" ")}`)).toEqual([]);

    // The button, Escape, an outside click and moving focus away each close it.
    await collapse.click();
    await expect(expand).toHaveAttribute("aria-expanded", "false");
    await expand.click();
    await page.keyboard.press("Escape");
    await expect(expand).toBeFocused();
    await expect(copilot).toBeVisible();
    await expand.click();
    await page.mouse.click(before!.x + before!.width - 20, 500);
    await expect(expand).toBeVisible();
    await expand.click();
    await expect(collapse).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(expand).toBeVisible();

    // Choosing a page closes it and keeps Copilot open.
    await expand.click();
    await menu.getByRole("link", { name: "Home", exact: true }).click();
    await expect(page).toHaveURL(/\/app$/);
    await expect(expand).toBeVisible();
    await expect(copilot).toBeVisible();

    // Closing Copilot restores the full menu the user had before.
    await page.getByRole("button", { name: "Close Copilot" }).click();
    await expect(collapse).toBeVisible();
    // And a menu the user collapsed themselves comes back collapsed.
    await collapse.click();
    await page.getByRole("button", { name: "Copilot", exact: true }).click();
    await expand.click();
    await page.getByRole("button", { name: "Close Copilot" }).click();
    await expect(expand).toBeVisible();
  });

  test("docked Copilot reads Studio and writes only after approval, from any Studio screen", async ({ page, db, e2eUser }, testInfo) => {
    const doc = await db.document.create({ data: {
      userId: e2eUser.id, title: "Active CV", template: "aurora", data: JSON.parse(JSON.stringify(sampleCV)),
    } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    await page.goto("/app/studio");
    await page.getByRole("dialog", { name: "Cookie consent" }).getByRole("button", { name: "Decline", exact: true }).click();
    const paper = page.getByRole("region", { name: "CV preview", exact: true });
    await expect(paper).toContainText(sampleCV.basics.summary);
    await page.getByRole("button", { name: "Copilot", exact: true }).click();
    const panel = page.getByRole("complementary", { name: "Career Copilot" });
    const input = panel.getByRole("textbox", { name: "Message the Career Copilot" });
    const ask = async (message: string) => {
      await input.fill(message);
      await input.press("Enter");
    };
    await expect(panel.getByText("CV Studio · Edit")).toBeVisible();
    await ask("Read my summary");
    // No attachment yet: the initial choice is still explicit.
    await expect(panel.getByRole("button", { name: "Upload new CV" })).toBeVisible();
    await panel.getByRole("button", { name: "Use active Studio CV" }).click();
    const messages = panel.getByRole("log", { name: "Conversation messages" });
    await expect(messages.getByText(sampleCV.basics.summary, { exact: true })).toBeVisible();
    const change = "I build accessible products and reliable services.";
    const approval = panel.getByRole("region", { name: "Confirm CV changes" });
    await ask(`Set my summary to ${change}`);
    await expect(approval).toContainText(change);
    await expect(panel.getByRole("button", { name: "Use active Studio CV" })).toHaveCount(0);
    await expect(paper).not.toContainText(change);
    const approve = approval.getByRole("button", { name: "Approve and update Studio" });
    await expect(approve).toBeVisible();
    await testInfo.attach("studio-approval", { body: await page.screenshot(), contentType: "image/png" });
    await approval.getByRole("button", { name: "Cancel" }).click();
    await expect(paper).toContainText(sampleCV.basics.summary);
    expect(await db.documentRevision.count({ where: { documentId: doc.id } })).toBe(0);
    await ask(`Set my summary to ${change}`);
    await expect(approve).toBeVisible();
    await approve.click();
    await expect(paper).toContainText(change);
    await expect.poll(async () => (await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data).toMatchObject({ basics: { summary: change } });
    await expect(messages.getByText("Approved changes applied to your Studio CV.")).toBeVisible();
    const revision = await db.documentRevision.findFirstOrThrow({ where: { documentId: doc.id } });
    expect(revision).toMatchObject({
      source: "copilot", changedSections: ["basics"],
      before: { data: sampleCV, template: "aurora" },
      after: { data: { basics: { summary: change } }, template: "aurora" },
    });
    const historyUrl = `/api/v4/cv-resources?id=${doc.id}&history=true`;
    const headers = { "X-Orire-Actor": e2eUser.id };
    const history = await page.request.get(historyUrl, { headers });
    expect(history.ok()).toBe(true);
    expect(await history.json()).toMatchObject({ revisions: [{ id: revision.id, source: "copilot" }], nextCursor: null });
    const detail = await page.request.get(historyUrl + "&revisionId=" + revision.id, { headers });
    expect(await detail.json()).toMatchObject({ revision: { before: revision.before, after: revision.after } });
    expect((await page.request.get(historyUrl, { headers: { "X-Orire-Actor": "other-account" } })).status()).toBe(403);
    const elsewhere = "A change approved from another screen.";
    await ask(`Change my summary to ${elsewhere}`);
    await expect(approve).toBeVisible();
    await page.getByRole("navigation", { name: "Studio tools" }).getByRole("link", { name: "Simulate" }).click();
    await expect(panel.getByText("CV Studio · Simulate")).toBeVisible();
    // Looking at another screen does not change what was proposed. Nothing is written before approval.
    await expect(approval).toContainText(elsewhere);
    expect(await db.documentRevision.count({ where: { documentId: doc.id } })).toBe(1);
    await approve.click();
    await expect.poll(async () => (await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data).toMatchObject({ basics: { summary: elsewhere } });
    expect(await db.documentRevision.count({ where: { documentId: doc.id } })).toBe(2);
    const job = page.getByPlaceholder("Paste the full job posting here.");
    const posting = "We are hiring a backend engineer with experience in distributed services.";
    await job.fill(posting);
    await ask("Write a cover letter");
    const editor = panel.getByRole("group", { name: "Job attachment" });
    await expect(panel.getByRole("button", { name: "Use active Studio CV" })).toHaveCount(0);
    await expect(editor.getByRole("textbox", { name: "Job description" })).toHaveValue(posting);
    await editor.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(panel.getByRole("button", { name: "Cancel request" })).toHaveCount(0);
    const revisedJob = `${posting} SQL is required.`;
    await input.fill(`Set the job description to ${revisedJob}`);
    await input.press("Enter");
    await expect(job).toHaveValue(posting);
    await editor.getByRole("button", { name: "Approve and update Studio" }).click();
    await expect(job).toHaveValue(revisedJob);
    await page.getByRole("navigation", { name: "Studio tools" }).getByRole("link", { name: "Edit" }).click();
    await expect(paper).toContainText(elsewhere);
  });

  test("attached CV and temporary JD take precedence over a different active Studio context", async ({ page, db, e2eUser }, testInfo) => {
    test.setTimeout(60_000);
    const doc = await db.document.create({ data: {
      userId: e2eUser.id, title: "Active Studio CV", template: "aurora", data: JSON.parse(JSON.stringify(sampleCV)),
    } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    const studioJob = "We are hiring a product designer experienced with accessibility and user research.";
    const chatJob = "We are hiring a backend engineer. Responsibilities include Java services and database development.";
    const revisedJob = chatJob + " Kotlin experience is preferred.";
    const chatCv = "Jane Example\nSoftware Engineer\nSummary\nDeveloped Java payment services for clients.\nWork Experience\nSoftware Engineer at Example Ltd\nSkills: Java and SQL";
    let reviews = 0, letters = 0;
    await page.route("**/api/occ/advise", async route => {
      const body = route.request().postDataJSON();
      expect(body.cv).toContain("Jane Example");
      expect(body.cv).not.toContain(sampleCV.basics.fullName);
      expect(body.description).toBe(revisedJob);
      reviews++;
      await route.fulfill({ json: { advice: { summary: "Review of attached CV " + reviews, recommendations: [], nextSteps: [] } } });
    });
    await page.route("**/api/ai/cover-letter", async route => {
      expect(route.request().postDataJSON()).toMatchObject({
        cv: { basics: { fullName: "Jane Example" } }, jobDescription: revisedJob,
      });
      letters++;
      await route.fulfill({ json: { ok: true, raw: JSON.stringify({ opening: "Attached CV cover letter", body: ["I build Java services."], closing: "Thank you.", signoff: "Regards," }) } });
    });
    await page.goto("/app/studio/simulate");
    await page.getByRole("dialog", { name: "Cookie consent" }).getByRole("button", { name: "Decline", exact: true }).click();
    await expect(page.getByText("Using: Active Studio CV", { exact: true })).toBeVisible();
    const studioField = page.getByPlaceholder("Paste the full job posting here.");
    await studioField.fill(studioJob);
    await page.getByRole("button", { name: "Copilot", exact: true }).click();
    await page.getByRole("button", { name: "Expand Copilot" }).click();
    await openContext(page);
    await page.getByPlaceholder("…or paste your CV text").fill(chatCv);
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await openJob(page);
    const editor = page.getByRole("group", { name: "Job attachment" });
    await editor.getByRole("textbox", { name: "Job description" }).fill(chatJob);
    await editor.getByLabel("Save this job description with the chat").uncheck();
    await editor.getByRole("button", { name: "Done", exact: true }).click();
    const context = page.locator(".occ4-head .occ4-ctx");
    await expect(context.getByRole("button", { name: "CV attached" })).toBeVisible();
    await expect(context.getByRole("button", { name: "Job description attached" })).toBeVisible();

    const composer = page.getByRole("textbox", { name: "Message the Career Copilot" });
    const log = page.getByRole("log", { name: "Conversation messages" });
    const ask = async (message: string) => { await composer.fill(message); await composer.press("Enter"); };
    await ask("Read my job description");
    await expect(log.getByText(chatJob, { exact: true })).toBeVisible();
    await expect(log.getByText(studioJob, { exact: true })).toHaveCount(0);
    await ask("Read my Studio JD");
    await expect(log.getByText(studioJob, { exact: true })).toBeVisible();
    await ask("Read my summary");
    await expect(log.getByText("Developed Java payment services for clients.", { exact: true })).toBeVisible();
    await ask(`Set my job description to ${revisedJob}`);
    await expect(editor.getByRole("textbox", { name: "Job description" })).toHaveValue(revisedJob);
    await expect(editor.getByLabel("Save this job description with the chat")).not.toBeChecked();
    await editor.getByRole("button", { name: "Done", exact: true }).click();

    // Auto and selected specialists consume the same attachment, without a second choice.
    await ask("Review my CV");
    await expect(log.getByText("Review of attached CV 1", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Agent: Auto" }).click();
    await page.getByRole("menuitemradio", { name: /^CV Review/ }).click();
    await ask("Focus on backend skills.");
    await expect(log.getByText("Review of attached CV 2", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Agent: CV Review" }).click();
    await page.getByRole("menuitemradio", { name: /^Cover Letter/ }).click();
    await ask("Write a concise application letter.");
    await expect(log.getByText("Attached CV cover letter", { exact: true })).toBeVisible();
    expect(reviews).toBe(2);
    expect(letters).toBe(1);
    await expect(log.getByText("Which CV should I use for this request?", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Cancel request" })).toHaveCount(0);
    await testInfo.attach("attached-context-desktop", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator(".occ4-head .occ4-ctx").getByRole("button", { name: "CV attached" })).toBeVisible();
    await expect(page.locator(".occ4-head .occ4-ctx").getByRole("button", { name: "Job description attached" })).toBeVisible();
    await testInfo.attach("attached-context-mobile", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("button", { name: "Close Copilot" }).click();
    await expect(studioField).toHaveValue(studioJob);
    expect((await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data).toEqual(sampleCV);
  });

  test("Studio and Copilot share the current job and linked application both ways", async ({ page, db, e2eUser }, testInfo) => {
    const app = await db.occApplication.create({ data: { userId: e2eUser.id, company: "Example Payments", role: "Backend Engineer" } });
    const first = "Backend engineer experienced with Java, Kotlin, SQL and secure payment services.";
    const second = first + " Experience with distributed systems is preferred.";
    await page.goto("/app/studio/simulate");
    await page.getByRole("dialog", { name: "Cookie consent" }).getByRole("button", { name: "Decline", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Prepare a job description" })).toBeVisible();
    const studio = page.getByRole("region", { name: "Workspace job" });
    const job = page.getByPlaceholder("Paste the full job posting here.");
    await job.fill(first);
    await studio.getByLabel("Linked application (optional)").selectOption(app.id);
    await studio.getByRole("button", { name: "Save to workspace" }).click();
    await expect(studio.getByText("Saved to your workspace.", { exact: true })).toBeVisible();
    const initial = await db.workspaceJob.findUniqueOrThrow({ where: { userId: e2eUser.id } });
    expect(initial.description).toBe(first);
    expect(initial.applicationId).toBe(app.id);
    await testInfo.attach("shared-job-studio-desktop", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.getByRole("button", { name: "Copilot", exact: true }).click();
    await page.getByRole("button", { name: "Expand Copilot" }).click();
    await openJob(page);
    const editor = page.getByRole("group", { name: "Job attachment" });
    const panel = editor.getByRole("region", { name: "Workspace job" });
    await expect(editor.getByPlaceholder("…or paste the role's job description")).toHaveValue(first);
    await panel.getByRole("button", { name: "Workspace job options" }).click();
    await panel.getByRole("button", { name: "Use saved workspace job" }).click();
    const field = editor.getByPlaceholder("…or paste the role's job description");
    await expect(field).toHaveValue(first);
    await expect(panel.getByLabel("Linked application (optional)")).toHaveValue(app.id);
    await field.fill(second);
    await testInfo.attach("shared-job-copilot-desktop", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await panel.getByRole("button", { name: "Update workspace job" }).scrollIntoViewIfNeeded();
    await expect(panel.getByRole("button", { name: "Update workspace job" })).toBeInViewport();
    await testInfo.attach("shared-job-copilot-mobile", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await panel.getByRole("button", { name: "Update workspace job" }).click();
    await expect(panel.getByText("Saved to your workspace.", { exact: true })).toBeVisible();
    const updated = await db.workspaceJob.findUniqueOrThrow({ where: { userId: e2eUser.id } });
    expect(updated.id).toBe(initial.id);
    expect(updated.description).toBe(second);
    expect(updated.applicationId).toBe(app.id);
    await editor.getByRole("button", { name: "Done", exact: true }).click();
    await page.getByRole("button", { name: "Close Copilot" }).click();
    await expect(job).toHaveValue(second);
    await job.fill(first);
    await page.getByRole("button", { name: "Copilot", exact: true }).click();
    await page.getByRole("button", { name: "Preview job description" }).click();
    await expect(field).toHaveValue(first);
    await editor.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.getByRole("button", { name: "Close Copilot" }).click();
    await studio.getByRole("button", { name: "Use saved workspace job" }).click();
    await studio.getByRole("button", { name: "Replace local job" }).click();
    await expect(job).toHaveValue(second);
    await expect(studio.getByLabel("Linked application (optional)")).toHaveValue(app.id);
    expect(await db.workspaceJob.count({ where: { userId: e2eUser.id } })).toBe(1);
  });

  test("workspace job rejects stale writes and foreign applications and detaches removed applications", async ({ page, db, e2eUser }) => {
    const foreign = await db.user.create({ data: { name: "Other workspace owner" } });
    try {
      const theirApp = await db.occApplication.create({ data: { userId: foreign.id, company: "Private employer" } });
      const app = await db.occApplication.create({ data: { userId: e2eUser.id, company: "My employer" } });
      const url = "/api/v4/workspace-job";
      const headers = { "X-Orire-Actor": e2eUser.id };
      const content = { description: "Senior engineer responsible for distributed application services.", applicationId: app.id };
      expect((await page.request.put(url, { data: { expected: null, content } })).status()).toBe(403);
      expect((await page.request.put(url, { headers, data: { expected: null, content: { ...content, applicationId: theirApp.id } } })).status()).toBe(404);
      const writes = await Promise.all([page.request.put(url, { headers, data: { expected: null, content } }), page.request.put(url, { headers, data: { expected: null, content } })]);
      expect(writes.map(r => r.status()).sort()).toEqual([200, 409]);
      const read = await page.request.get(url);
      expect(read.headers()["cache-control"]).toContain("no-store");
      const view = await read.json();
      expect(view.applications.map((a: { id: string }) => a.id)).toEqual([app.id]);
      const expected = { id: view.job.id, updatedAt: view.job.updatedAt };
      expect((await page.request.put(url, { headers, data: { expected, content: { ...content, applicationId: theirApp.id } } })).status()).toBe(404);
      expect((await page.request.delete("/api/occ/applications/" + app.id)).status()).toBe(200);
      const detached = (await (await page.request.get(url)).json()).job;
      expect(detached).toMatchObject({ id: expected.id, description: content.description, applicationId: null });
      expect(detached.updatedAt).not.toBe(expected.updatedAt);
      expect((await page.request.put(url, { headers, data: { expected, content: { ...content, applicationId: null } } })).status()).toBe(409);
      expect(await db.workspaceJob.count({ where: { userId: foreign.id } })).toBe(0);
    } finally { await db.user.delete({ where: { id: foreign.id } }); }
  });

  test("saving a temporary chat job to the workspace requires separate consent", async ({ page, db, e2eUser }) => {
    await openCopilot(page);
    await openJob(page);
    const editor = page.getByRole("group", { name: "Job attachment" });
    await editor.getByPlaceholder("…or paste the role's job description").fill("Software engineer responsible for designing secure payment services.");
    const retention = editor.getByLabel("Save this job description with the chat");
    await retention.uncheck();
    const panel = editor.getByRole("region", { name: "Workspace job" });
    await panel.getByRole("button", { name: "Workspace job options" }).click();
    await panel.getByRole("button", { name: "Save to workspace" }).click();
    await expect(panel.getByRole("group", { name: "Confirm workspace job action" })).toContainText("separately");
    await panel.getByRole("button", { name: "Cancel", exact: true }).click();
    expect(await db.workspaceJob.count({ where: { userId: e2eUser.id } })).toBe(0);
    await panel.getByRole("button", { name: "Save to workspace" }).click();
    await panel.getByRole("button", { name: "Confirm workspace save" }).click();
    await expect(panel.getByText("Saved to your workspace.", { exact: true })).toBeVisible();
    await expect(retention).not.toBeChecked();
    expect(await db.workspaceJob.count({ where: { userId: e2eUser.id } })).toBe(1);
    await editor.getByRole("button", { name: "Done", exact: true }).click();
  });

  test("opening an unsaved Copilot CV switches Studio without overwriting its saved CV", async ({ page, db, e2eUser }, testInfo) => {
    const keep = { ...sampleCV, basics: { ...sampleCV.basics, summary: "Unique saved Studio content to preserve" } };
    const doc = await db.document.create({ data: {
      userId: e2eUser.id, title: "Keep this Studio CV", data: JSON.parse(JSON.stringify(keep)),
    } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    await page.goto("/app/studio");
    await page.getByRole("dialog", { name: "Cookie consent" }).getByRole("button", { name: "Decline", exact: true }).click();
    await expect(page.getByRole("region", { name: "CV preview", exact: true })).toContainText(keep.basics.summary);
    await page.getByRole("button", { name: "Copilot", exact: true }).click();
    await page.getByRole("button", { name: "Expand Copilot" }).click();
    await openContext(page);
    await page.getByPlaceholder("…or paste your CV text").fill("Jane Example\nSoftware Engineer\nWork Experience\nSoftware Engineer at Example Ltd\nSkills: Java and SQL");
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await page.locator(".occ4-head .occ4-pv-toggle").click();
    await page.getByRole("button", { name: "Studio →" }).click();
    await expect(page.getByText("Open in Studio?", { exact: true })).toBeVisible();
    await expect(page.getByText(/Your other saved CVs are not overwritten/)).toBeVisible();
    expect(await db.document.count({ where: { userId: e2eUser.id } })).toBe(1);
    await testInfo.attach("shared-cv-handoff-confirmation", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.getByRole("button", { name: "Switch & open the editor" }).click();
    await expect(page.getByRole("region", { name: "CV preview", exact: true })).toContainText("Jane Example");
    await expect.poll(async () => await db.document.count({ where: { userId: e2eUser.id } })).toBe(2);
    expect((await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data).toEqual(keep);
    expect((await db.user.findUniqueOrThrow({ where: { id: e2eUser.id } })).activeDocumentId).not.toBe(doc.id);
  });

  test("an earlier library card cannot discard a later unsaved CV without consent", async ({ page, db, e2eUser }) => {
    await db.document.create({ data: {
      userId: e2eUser.id, title: "Saved library CV", data: JSON.parse(JSON.stringify(sampleCV)),
    } });
    await openCopilot(page);
    await page.getByRole("button", { name: "Tools and attachments" }).click();
    await page.getByRole("menuitem", { name: "Choose from library" }).click();
    const saved = page.locator(".occ4-lib-row").filter({ hasText: "Saved library CV" });
    await expect(saved).toBeVisible();
    await openContext(page);
    await page.getByPlaceholder("…or paste your CV text").fill("Jane Example\nSoftware Engineer\nWork Experience\nSoftware Engineer at Example Ltd\nSkills: Java and SQL");
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await expect(page.locator("#copilot-cv-paper")).toContainText("Jane Example");
    await saved.getByRole("button", { name: "Open", exact: true }).click();
    await expect(page.getByText("Replace the Copilot draft?", { exact: true })).toBeVisible();
    await expect(page.locator("#copilot-cv-paper")).toContainText("Jane Example");
    await page.getByRole("button", { name: "Open saved CV", exact: true }).click();
    await expect(page.locator("#copilot-cv-paper")).toContainText(sampleCV.basics.fullName);
  });

  test("shared CV writes are revision checked, owner scoped and never overwrite on activation", async ({ page, db, e2eUser }) => {
    const url = "/api/v4/cv-resources";
    const headers = { "X-Orire-Actor": e2eUser.id };
    expect((await page.request.post(url, { data: {}, headers: { "X-Orire-Actor": "other" } })).status()).toBe(403);
    const content = { data: sampleCV, template: "aurora" };
    const created = await page.request.post(url, { headers, data: { content, title: "Original", activate: true, expectedActive: null } });
    expect(created.status()).toBe(201);
    const first = (await created.json()).resource;
    const expected = { id: first.id, updatedAt: first.updatedAt };
    const next = { data: { ...sampleCV, basics: { ...sampleCV.basics, summary: "Updated from Copilot" } }, template: "noir" };
    const write = await page.request.patch(url, { headers, data: { expected, content: next } });
    expect(write.status()).toBe(200);
    const current = (await write.json()).resource;
    expect(current).toMatchObject({ id: first.id, title: "Original", ...next });
    expect((await page.request.patch(url, { headers, data: { expected, content } })).status()).toBe(409);
    expect((await page.request.post(url, { headers, data: { content, title: "Stale switch", activate: true, expectedActive: expected } })).status()).toBe(409);
    expect((await page.request.patch(url, { headers, data: { expected, content: { ...content, template: "unknown" } } })).status()).toBe(400);
    const createdCopy = await page.request.post(url, { headers, data: { content, title: "Independent version" } });
    const copy = (await createdCopy.json()).resource;
    expect(createdCopy.status()).toBe(201);
    expect((await page.request.get(url).then(r => r.json())).resource.id).toBe(first.id);
    expect((await page.request.put(url, { headers, data: { expected: { id: copy.id, updatedAt: copy.updatedAt }, expectedActive: { id: current.id, updatedAt: current.updatedAt } } })).status()).toBe(200);
    expect((await page.request.get(url).then(r => r.json())).resource.id).toBe(copy.id);
    expect((await page.request.get(url + "?id=" + first.id).then(r => r.json())).resource.data).toEqual(next.data);
    const stranger = await db.user.create({ data: { name: "Separate CV owner" } });
    try {
      const other = await db.document.create({ data: { userId: stranger.id, title: "Private", data: JSON.parse(JSON.stringify(sampleCV)) } });
      const foreign = { id: other.id, updatedAt: other.updatedAt.toISOString() };
      expect((await page.request.get(url + "?id=" + other.id)).status()).toBe(404);
      expect((await page.request.patch(url, { headers, data: { expected: foreign, content: next } })).status()).toBe(404);
      expect((await page.request.put(url, { headers, data: { expected: foreign, expectedActive: null } })).status()).toBe(404);
      expect((await db.document.findUniqueOrThrow({ where: { id: other.id } })).data).toEqual(sampleCV);
      expect(await db.document.count({ where: { userId: e2eUser.id } })).toBe(2);
    } finally { await db.user.delete({ where: { id: stranger.id } }); }
  });

  test("an in-flight reply survives close and reopen without a duplicate request", async ({ page }) => {
    let requests = 0;
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/api/occ/chat", async route => {
      requests++;
      await pending;
      await route.fulfill({ json: { intent: null, reply: "Your conversation is still here." } });
    });
    try {
      await openCopilot(page);
      await page.getByRole("button", { name: "Dock Copilot" }).click();
      const composer = page.getByRole("textbox", { name: "Message the Career Copilot" });
      await composer.fill("What should I focus on this week?");
      await composer.press("Enter");
      await expect.poll(() => requests).toBe(1);
      await page.getByRole("button", { name: "Expand Copilot" }).click();
      await page.getByRole("button", { name: "Close Copilot" }).click();
      await expect(composer).toBeHidden();
      release();
      await page.getByRole("button", { name: "Copilot", exact: true }).click();
      await expect(page.getByText("Your conversation is still here.", { exact: true })).toBeVisible();
      expect(requests).toBe(1);
    } finally { release(); }
  });

  test("a message with no keyword gets a model reply and a button for the action it suggests", async ({ page }) => {
    let calls = 0;
    await page.route("**/api/occ/chat", async (route) => {
      calls++;
      const body = route.request().postDataJSON();
      expect(body.message).toBe("What should I focus on this week?");
      await route.fulfill({ json: { intent: "review", reply: "Start by checking your CV against the role." } });
    });
    await openCopilot(page);
    const box = page.getByRole("textbox", { name: "Message the Career Copilot" });
    await box.fill("What should I focus on this week?");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.getByText("Start by checking your CV against the role.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Review my CV" }).last()).toBeVisible();
    expect(calls).toBe(1);
  });

  test("multi-turn chat retains prior replies and isolates CV and job context between conversations", async ({ page }, testInfo) => {
    const requests: Array<{ message: string; history: Array<{ role: string; text: string }>; cv?: string; description?: string }> = [];
    await page.route("**/api/occ/chat", async route => {
      requests.push(route.request().postDataJSON());
      await route.fulfill({ json: { intent: null, reply: "Response " + requests.length } });
    });
    await openCopilot(page);
    const box = page.getByRole("textbox", { name: "Message the Career Copilot" });
    const firstCv = "Jane Example\nWork Experience\nSoftware Engineer at Alpha Ltd\nSkills: Java and SQL";
    const firstJd = "We are hiring a backend engineer. Responsibilities include Java services and database development.";
    const secondCv = "Sam Example\nWork Experience\nTeacher at Beta School\nSkills: Mathematics and teaching";
    const secondJd = "We are hiring a teacher. Responsibilities include mathematics lessons and curriculum planning.";
    async function context(cv: string, jd: string) {
      await openContext(page);
      await page.getByPlaceholder("…or paste your CV text").fill(cv);
      await page.getByRole("button", { name: "Done", exact: true }).click();
      await openJob(page);
      await page.getByPlaceholder("…or paste the role's job description").fill(jd);
      await page.getByRole("button", { name: "Done", exact: true }).click();
    }
    async function send(message: string, number: number) {
      const saved = nextSave(page);
      await box.fill(message);
      await box.press("Enter");
      await expect(page.getByText("Response " + number, { exact: true })).toBeVisible();
      expect(await (await saved).json()).toMatchObject({ saved: true });
    }
    await context(firstCv, firstJd);
    await send("What should I focus on?", 1);
    await send("Can you explain that further?", 2);
    expect(requests[1]).toMatchObject({ cv: firstCv, description: firstJd, history: [
      { role: "you", text: "What should I focus on?" },
      { role: "OCC", text: "Response 1" },
    ] });
    await page.getByRole("button", { name: "New chat", exact: true }).click();
    await context(secondCv, secondJd);
    await send("Where should I begin?", 3);
    expect(requests[2]).toMatchObject({ cv: secondCv, description: secondJd, history: [] });
    await page.getByRole("button", { name: /^What should I focus on\?/ }).click();
    await expect(page.getByText("Response 2", { exact: true })).toBeVisible();
    await expect(page.getByText("Response 3", { exact: true })).toHaveCount(0);
    await send("What else can I do?", 4);
    expect(requests[3]).toMatchObject({ cv: firstCv, description: firstJd, history: [
      { role: "you", text: "What should I focus on?" },
      { role: "OCC", text: "Response 1" },
      { role: "you", text: "Can you explain that further?" },
      { role: "OCC", text: "Response 2" },
    ] });
    await testInfo.attach("multi-turn-context-isolation", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
  });

  test("confirm a mixed paste before sending only the instruction, retaining the CV across roles", async ({ page }, testInfo) => {
    const cv = "Jane Example\nWork Experience\nEngineer at Example Ltd\nSkills: SQL and Java";
    const job = "We are hiring a backend engineer. Responsibilities include operating Java services.";
    const second = "We are hiring a data analyst. Responsibilities include preparing SQL reports.";
    const instruction = "Review my CV for this job";
    const requests: { description: string; cv: string; guidance: { instruction: string } }[] = [];
    await page.route("**/api/occ/advise", async route => {
      requests.push(route.request().postDataJSON());
      await route.fulfill({ json: { advice: { summary: "Review number " + requests.length, recommendations: [], nextSteps: [] } } });
    });
    await openCopilot(page);
    const input = page.getByRole("textbox", { name: "Message the Career Copilot" });
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await input.fill(cv);
    await input.press("Enter");
    await expect(button("CV")).toHaveAttribute("aria-pressed", "true");
    await button("Attach").click();
    await input.fill(instruction + "\n\n" + job);
    await input.press("Enter");
    await expect(page.getByLabel("Instruction", { exact: true })).toHaveValue(instruction);
    await expect(page.getByRole("textbox", { name: "Job description" })).toHaveValue(job);
    expect(requests).toHaveLength(0);
    await testInfo.attach("desktop-mixed-paste", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await button("Attach & continue").click();
    await expect(page.getByText("Review number 1")).toBeVisible();
    expect(requests[0]).toMatchObject({ description: job, guidance: { instruction } });
    expect(requests[0].cv).toContain("SQL and Java");
    await page.setViewportSize({ width: 390, height: 844 });
    await input.fill(second + "\n\n" + instruction);
    await input.press("Enter");
    await expect(page.getByText(/This replaces the current job description/)).toBeVisible();
    await testInfo.attach("mobile-replace-role", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await button("Attach & continue").click();
    await expect(page.getByText("Review number 2")).toBeVisible();
    expect(requests).toHaveLength(2);
    expect(requests[1]).toEqual(expect.objectContaining({ description: second, cv: requests[0].cv, guidance: { instruction } }));
    const thread = page.locator(".occ4-thread");
    await expect(thread).not.toContainText(second);
    await expect(thread).not.toContainText(job);
    await expect(thread.getByText("Review number 1")).toHaveCount(1);
  });

  test("a document suggestion can be corrected, cancelled or sent as ordinary chat", async ({ page }) => {
    const value = "Responsibilities and requirements for a manager:\nI need advice on describing my engineering responsibilities.";
    let calls = 0;
    await page.route("**/api/occ/chat", async route => {
      calls++;
      expect(route.request().postDataJSON()).toEqual({ message: value, history: [] });
      await route.fulfill({ json: { reply: "Use a specific example.", intent: null } });
    });
    await openCopilot(page);
    const input = page.getByRole("textbox", { name: "Message the Career Copilot" });
    await input.fill(value);
    await input.press("Enter");
    await page.getByRole("button", { name: "CV", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "CV text" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(input).toHaveValue(value);
    expect(calls).toBe(0);
    await input.press("Enter");
    await page.getByRole("button", { name: "Send as message" }).click();
    await expect(page.getByText("Use a specific example.")).toBeVisible();
    expect(calls).toBe(1);
    await expect(page.locator(".occ4-document")).toHaveCount(0);
  });

  test("replacing a CV with the same summary invalidates earlier approvals even after switching back", async ({ page }) => {
    const summary = "Developed Java payment services for clients.";
    const cv = "Jane Example\nSoftware Engineer\nSummary\n" + summary + "\nWork Experience\nSoftware Engineer at Example Ltd\nSkills: Java and SQL";
    await page.route("**/api/occ/advise", route => route.fulfill({ json: { advice: {
      summary: "Earlier review", nextSteps: [], recommendations: [{
        requirement: "Clarity", assessment: "supported", cvEvidence: summary,
        sampleWording: "Developed payment services using Java for clients.", suggestion: "Rephrase the evidence.", question: null,
      }],
    } } }));
    await openCopilot(page);
    const input = page.getByRole("textbox", { name: "Message the Career Copilot" });
    await input.fill("Review my CV");
    await input.press("Enter");
    await expect(page.getByRole("button", { name: "Add CV", exact: true })).toBeVisible();
    await input.fill(cv);
    await input.press("Enter");
    await page.getByRole("button", { name: "Attach & continue" }).click();
    const apply = page.getByRole("button", { name: "Apply to my CV", exact: true });
    await expect(apply).toBeVisible();
    for (const text of [cv.replace("Jane", "Joan"), cv]) {
      await input.fill(text);
      await input.press("Enter");
      await page.getByRole("button", { name: "Attach", exact: true }).click();
    }
    await apply.click();
    await expect(page.getByRole("alert").filter({ hasText: "Your draft has changed" })).toBeVisible();
    await expect(page.locator(".occ4-applied")).toHaveCount(0);
  });

  test("independent attachment previews, cancellation and removal preserve the other document and input", async ({ page }, testInfo) => {
    await openCopilot(page);
    const input = page.getByRole("textbox", { name: "Message the Career Copilot" });
    const cv = "Jane Example\nWork Experience\nSoftware Engineer at Example Ltd\nSkills: Java and SQL";
    const job = "We are hiring a backend engineer. Responsibilities include Java services and database development.";
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const field = page.getByRole("textbox", { name: "CV text" });
    const role = page.getByRole("textbox", { name: "Job description" });
    await input.fill("Keep this draft");
    await expect(input).toHaveValue("Keep this draft");
    await openJob(page);
    await expect(field).toHaveCount(0);
    await role.fill(job);
    await button("Done").click();
    await expect(input).toHaveValue("Keep this draft");
    await expect(button("Preview CV")).toHaveCount(0);
    await openContext(page);
    await expect(role).toHaveCount(0);
    await page.getByLabel("Upload CV", { exact: true }).setInputFiles({ name: "Jane-CV.txt", mimeType: "text/plain", buffer: Buffer.from(cv) });
    await expect(field).toHaveValue(cv);
    await testInfo.attach("desktop-cv-only-editor", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await button("Done").click();
    await button("Preview CV").click();
    await field.fill("discard me");
    await field.press("Escape");
    await button("Preview CV").click();
    await expect(field).toHaveValue(cv);
    await button("Done").click();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(button("Remove CV")).toBeInViewport();
    await expect(button("Remove job description")).toBeInViewport();
    await testInfo.attach("mobile-attachments", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await expect(page.locator(".occ4-composer")).toBeInViewport({ ratio: 1 });
    await button("Remove CV").click();
    await expect(button("Preview CV")).toHaveCount(0);
    await button("Preview job description").click();
    await expect(role).toHaveValue(job);
    await testInfo.attach("mobile-job-only-editor", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await button("Done").click();
    await button("Remove job description").click();
    await expect(page.locator(".occ4-document")).toHaveCount(0);
    await expect(input).toHaveValue("Keep this draft");
  });

  test("CV-only review and refinement run without role matching", async ({ page }) => {
    let calls = 0;
    let matches = 0;
    await page.route("**/api/occ/match", async route => { matches++; await route.fulfill({ json: {} }); });
    await page.route("**/api/occ/advise", async route => {
      calls++;
      expect(route.request().postDataJSON()).toMatchObject({ description: "", general: true });
      await route.fulfill({ json: { advice: { summary: "General quality feedback", recommendations: [], nextSteps: [] } } });
    });
    await page.route("**/api/ai/refine", async route => {
      expect(route.request().postDataJSON()).toMatchObject({ jobDescription: "", general: true });
      await route.fulfill({ json: { ok: true, raw: JSON.stringify({ summary: "Developed payment services using Java for clients." }) } });
    });
    await openCopilot(page);
    const input = page.getByRole("textbox", { name: "Message the Career Copilot" });
    await input.fill("Review my CV");
    await input.press("Enter");
    await page.getByRole("button", { name: "Add CV", exact: true }).click();
    await page.getByRole("textbox", { name: "CV text" }).fill("Jane Example\nSoftware Engineer\nSummary\nDeveloped Java payment services for clients.\nWork Experience\nSoftware Engineer at Example Ltd\nSkills: Java and SQL");
    expect(calls).toBe(0);
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await expect(page.getByText("General quality feedback")).toBeVisible();
    await input.fill("Refine my CV");
    await input.press("Enter");
    await expect(page.getByText("Refine — suggested edits")).toBeVisible();
    expect(calls).toBe(1);
    expect(matches).toBe(0);
  });

  test("explicit specialist switching cancels the previous pending action and respects job-only context", async ({ page }, testInfo) => {
    const job = "We are hiring a backend engineer. Responsibilities include Java services and database development.";
    const cv = "Jane Example\nSoftware Engineer\nSummary\nDeveloped Java payment services for clients.\nWork Experience\nSoftware Engineer at Example Ltd\nSkills: Java and SQL";
    const reviews: Array<{ cv: string; description: string; general: boolean; guidance: unknown }> = [];
    let letters = 0;
    await page.route("**/api/occ/advise", async route => {
      reviews.push(route.request().postDataJSON());
      await route.fulfill({ json: { advice: { summary: "Review result " + reviews.length, recommendations: [], nextSteps: [] } } });
    });
    await page.route("**/api/ai/cover-letter", async route => {
      letters++;
      expect(route.request().postDataJSON()).toMatchObject({ jobDescription: job });
      await route.fulfill({ json: { ok: true, raw: JSON.stringify({ opening: "New cover letter", body: ["I build Java services."], closing: "Thank you.", signoff: "Regards," }) } });
    });
    await openCopilot(page);
    const input = page.getByRole("textbox", { name: "Message the Career Copilot" });
    const send = page.getByRole("button", { name: "Send", exact: true });
    const mode = async (label: string) => {
      await page.getByRole("button", { name: /^Agent: / }).click();
      await page.getByRole("menuitemradio", { name: new RegExp("^" + label) }).click();
    };
    await openJob(page);
    await page.getByPlaceholder("…or paste the role's job description").fill(job);
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await mode("Cover Letter");
    await input.fill("Write a concise application letter.");
    await send.click();
    await expect(page.getByRole("button", { name: "Add CV", exact: true })).toBeVisible();
    await mode("CV Review");
    await expect(page.getByRole("button", { name: "Cancel request" })).toHaveCount(0);
    await openContext(page);
    await page.getByPlaceholder("…or paste your CV text").fill(cv);
    await page.getByRole("button", { name: "Done", exact: true }).click();
    // Selecting a mode or attaching a CV never launches a specialist on its own.
    expect(letters).toBe(0);
    expect(reviews).toHaveLength(0);
    await input.fill("Focus on backend skills.");
    await send.click();
    await expect(page.getByText("Review result 1", { exact: true })).toBeVisible();
    expect(reviews[0]).toMatchObject({ description: job, general: false, guidance: { instruction: "Focus on backend skills." } });
    await page.getByRole("button", { name: "Remove job description" }).click();
    await input.fill("Make it shorter");
    await send.click();
    await expect(page.getByText("Review result 2", { exact: true })).toBeVisible();
    expect(reviews[1]).toMatchObject({ description: "", general: true, guidance: { instruction: "Make it shorter" } });
    expect(reviews[1].guidance).toEqual({ instruction: "Make it shorter" });
    await mode("Cover Letter");
    await send.click();
    await expect(page.getByRole("button", { name: "Add job description", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Cancel request" }).click();
    await openJob(page);
    await page.getByPlaceholder("…or paste the role's job description").fill(job);
    await page.getByRole("button", { name: "Done", exact: true }).click();
    expect(letters).toBe(0);
    await send.click();
    await expect(page.getByText("New cover letter", { exact: true })).toBeVisible();
    expect(letters).toBe(1);
    await testInfo.attach("specialist-context-matrix", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
  });

  test("editing and undoing a working CV isolate Auto history from previous evidence", async ({ page, db, e2eUser }, testInfo) => {
    const original = "Developed payment services in Java for Alpha clients.";
    const edited = "Developed payment services in Kotlin for Beta clients.";
    const requests: Array<{ cv?: string; history: Array<{ text: string }> }> = [];
    await page.route("**/api/occ/chat", async route => {
      requests.push(route.request().postDataJSON());
      await route.fulfill({ json: { intent: requests.length === 1 ? "review" : null, reply: "Context response " + requests.length } });
    });
    await openCopilot(page);
    await openContext(page);
    await page.getByPlaceholder("…or paste your CV text").fill("Jane Example\nSoftware Engineer\nSummary\n" + original + "\nWork Experience\nSoftware Engineer at Example Ltd\nSkills: Java");
    await page.getByRole("button", { name: "Done", exact: true }).click();
    const box = page.getByRole("textbox", { name: "Message the Career Copilot" });
    async function ask(text: string, n: number) {
      await box.fill(text);
      await box.press("Enter");
      await expect(page.getByText("Context response " + n, { exact: true })).toBeVisible();
    }
    await ask("What should I focus on?", 1);
    await expect(page.getByText("Context response 1", { exact: true })).toBeVisible();
    await page.locator(".occ4-head .occ4-pv-toggle").click();
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    const field = page.getByRole("textbox", { name: "Professional summary", exact: true });
    await expect(field).toHaveValue(original);
    await field.fill(edited);
    await field.blur();
    await expect(page.locator("#copilot-cv-paper")).toContainText(edited);
    await ask("What should I focus on now?", 2);
    expect(requests[1].history).toEqual([]);
    expect(requests[1].cv).toContain(edited);
    expect(requests[1].cv).not.toContain(original);
    await expect(page.getByText("Context response 1", { exact: true })).toHaveCount(1);
    await page.locator(".occ4-thread").getByRole("button", { name: "Review my CV", exact: true }).click();
    await expect(page.getByText("The attached documents have changed. Start a new request to use the current documents.", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(page.locator("#copilot-cv-paper")).toContainText(original);
    await ask("What should I focus on after undo?", 3);
    expect(requests[2].cv).toContain(original);
    expect(requests[2].cv).not.toContain(edited);
    expect(requests[2].history.map(m => m.text)).not.toContain("Context response 2");
    await expect.poll(async () => {
      const row = await db.occConversation.findFirst({ where: { userId: e2eUser.id }, select: { historyStart: true } });
      return row?.historyStart ?? 0;
    }).toBeGreaterThanOrEqual(4);
    await testInfo.attach("edited-context-boundary", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
  });

  test("interview practice can start with neither document", async ({ page }) => {
    await page.route("**/api/occ/interview", async route => {
      const body = route.request().postDataJSON();
      expect(body).toMatchObject({ mode: "question", description: "", general: true });
      expect(body.cv).toBeUndefined();
      await route.fulfill({ json: { question: { question: "How do you prioritise competing tasks?", focus: "Organisation", answerStarters: ["Give an example.", "Describe your approach."] } } });
    });
    await openCopilot(page);
    await page.getByRole("button", { name: "Agent: Auto" }).click();
    await page.getByRole("menuitemradio", { name: /Interview Coach/ }).click();
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.getByText("How do you prioritise competing tasks?")).toBeVisible();
  });

  test("invalid uploads preserve context and delayed parsing locks conversation switching", async ({ page }, testInfo) => {
    await openCopilot(page);
    await openContext(page);
    const cv = page.getByPlaceholder("…or paste your CV text");
    const upload = page.locator('input[type="file"]').first();
    const original = "Jane Example\nWork Experience\nSoftware Engineer at Example Ltd\nSkills: Java and SQL";
    await cv.fill(original);
    await upload.setInputFiles({ name: "invalid.csv", mimeType: "text/csv", buffer: Buffer.from("invalid") });
    await expect(page.getByRole("alert").filter({ hasText: "Upload a PDF, DOCX or TXT document." })).toBeVisible();
    await expect(cv).toHaveValue(original);
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let started = false;
    await page.route("**/api/parse", async route => {
      started = true;
      await gate;
      await route.fulfill({ json: { files: [{ text: "short" }] } });
    });
    try {
      await upload.setInputFiles({ name: "delayed.pdf", mimeType: "application/pdf", buffer: Buffer.from("fixture") });
      await expect.poll(() => started).toBe(true);
      await expect(page.getByRole("button", { name: "New chat", exact: true })).toBeDisabled();
      await expect(page.getByRole("textbox", { name: "Message the Career Copilot" })).toBeDisabled();
      await expect(cv).toBeDisabled();
    } finally { release(); }
    await expect(page.getByRole("alert").filter({ hasText: "Not enough readable text found" })).toBeVisible();
    await expect(cv).toHaveValue(original);
    await expect(page.getByRole("button", { name: "New chat", exact: true })).toBeEnabled();
    await testInfo.attach("invalid-upload-context-preserved", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
  });

  test("search isolates chat titles and agent choices wait for Send", async ({ page, db, e2eUser }, testInfo) => {
    await db.occConversation.createMany({ data: ["Backend engineer", "Teaching role"].map(title => ({ userId: e2eUser.id, title })) });
    await openCopilot(page);
    const sidebar = page.getByRole("navigation", { name: "Copilot", exact: true });
    const search = sidebar.getByRole("searchbox", { name: "Search chats" });
    await expect(sidebar.getByText("Ask Copilot to")).toHaveCount(0);
    await expect(sidebar.getByRole("button", { name: "Teaching role", exact: true })).toBeVisible();
    await search.fill("BACKEND");
    await expect(sidebar.getByRole("button", { name: "Backend engineer", exact: true })).toBeVisible();
    await expect(sidebar.getByRole("button", { name: "Teaching role", exact: true })).toHaveCount(0);
    await search.fill("zzz");
    await expect(sidebar.getByText("No matching chats")).toBeVisible();
    await search.clear();
    const input = page.getByRole("textbox", { name: "Message the Career Copilot" });
    await input.fill("Help with this role");
    const picker = page.getByRole("button", { name: /^Agent: / });
    const thread = page.locator(".occ4-thread");
    const initial = await thread.innerText();
    await testInfo.attach("copilot-desktop", { body: await page.screenshot(), contentType: "image/png" });
    for (const label of ["CV Review", "Simulate", "Interview Coach", "Cover Letter", "Refine", "Auto"]) {
      await picker.click();
      await page.getByRole("menuitemradio", { name: new RegExp("^" + label) }).click();
      await expect(picker).toHaveAccessibleName("Agent: " + label);
      await expect(input).toHaveValue("Help with this role");
      await expect(input).toBeFocused();
      expect(await thread.innerText()).toBe(initial);
      await expect(page.locator(".occ4-context")).toHaveCount(0);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await picker.click();
    await expect(page.getByRole("menu")).toBeInViewport({ ratio: 1 });
    await testInfo.attach("copilot-mobile-agents", { body: await page.screenshot(), contentType: "image/png" });
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Tools and attachments" }).click();
    await expect(page.getByRole("menu")).toBeInViewport({ ratio: 1 });
    await testInfo.attach("copilot-mobile-tools", { body: await page.screenshot(), contentType: "image/png" });
    await page.getByRole("menuitem", { name: "Add job description" }).click();
    await expect(page.getByRole("textbox", { name: "Job description" })).toBeFocused();
    await expect(input).toHaveValue("Help with this role");
  });

  test("specialist menu supports keyboard focus and reduced motion", async ({ page }, testInfo) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openCopilot(page);
    const trigger = page.locator(".occ4-mode-btn");
    await trigger.focus();
    await trigger.press("Enter");
    const menu = page.getByRole("menu");
    const review = menu.getByRole("menuitemradio", { name: /CV Review/ });
    const auto = menu.getByRole("menuitemradio", { name: /^Auto/ });
    await expect(auto).toBeFocused();
    await auto.press("ArrowDown");
    await expect(review).toBeFocused();
    await review.press("ArrowDown");
    await expect(menu.getByRole("menuitemradio", { name: /Simulate/ })).toBeFocused();
    await page.keyboard.press("End");
    await expect(menu.getByRole("menuitemradio", { name: /Cover Letter/ })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(page.locator(".occ4-mode-btn")).toHaveCSS("outline-style", "solid");
    await page.setViewportSize({ width: 390, height: 844 });
    const drawer = page.getByRole("button", { name: "Conversations", exact: true });
    await drawer.click();
    await expect(page.locator(".v4-cop-panel")).toHaveCSS("transition-duration", "0s");
    const backdrop = page.getByRole("button", { name: "Close Copilot menu" });
    // The drawer intentionally covers the center of the full-screen backdrop.
    // Click the exposed right-hand portion, as a user would.
    const bounds = await backdrop.boundingBox();
    const panelBounds = await page.locator(".v4-cop-panel").boundingBox();
    if (!bounds || !panelBounds) throw new Error("Expected open drawer and backdrop");
    const exposedStart = panelBounds.x + panelBounds.width - bounds.x;
    expect(exposedStart).toBeLessThan(bounds.width);
    await backdrop.click({ position: { x: (exposedStart + bounds.width) / 2, y: bounds.height / 2 } });
    await expect(drawer).toBeFocused();
    await drawer.press("Enter");
    await expect(backdrop).toBeVisible();
    await page.getByRole("button", { name: "New chat", exact: true }).focus();
    await page.keyboard.press("Escape");
    await expect(backdrop).toBeHidden();
    await expect(drawer).toBeFocused();
    await testInfo.attach("reduced-motion-keyboard-focus", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
  });

  test("mobile history drawer keeps keyboard focus and delete confirmation defaults to keeping the chat", async ({ page, db, e2eUser }, testInfo) => {
    await db.occConversation.create({ data: {
      userId: e2eUser.id, title: "Keyboard delete fixture",
      messages: { create: { sequence: 0, sender: "OCC", text: "Synthetic history" } },
    } });
    await openCopilot(page);
    const log = page.getByRole("log", { name: "Conversation messages" });
    await expect(log).toHaveAttribute("aria-live", "polite");
    await page.setViewportSize({ width: 390, height: 844 });
    const opener = page.getByRole("button", { name: "Conversations", exact: true });
    await opener.press("Enter");
    const drawer = page.getByRole("dialog", { name: "Conversations" });
    const close = drawer.getByRole("button", { name: "Close conversations" });
    const remove = drawer.getByRole("button", { name: "Delete Keyboard delete fixture" });
    await expect(close).toBeFocused();
    await expect(drawer).toHaveAttribute("aria-modal", "true");
    await expect(page.locator(".v4-cop-content")).toHaveAttribute("inert", "");
    await expect(remove).toBeVisible();
    await close.press("Shift+Tab");
    await expect(drawer.locator(":focus")).toHaveCount(1);
    await page.keyboard.press("Tab");
    await expect(close).toBeFocused();
    await remove.press("Enter");
    const keep = drawer.getByRole("button", { name: "Keep chat" });
    await expect(keep).toBeFocused();
    const audit = await new AxeBuilder({ page }).include(".v4-cop-panel")
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    await testInfo.attach("mobile-history-wcag.json", { body: JSON.stringify(audit, null, 2), contentType: "application/json" });
    expect(audit.violations, JSON.stringify(audit.violations, null, 2)).toEqual([]);
    await testInfo.attach("mobile-history-delete-keyboard", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await keep.press("Enter");
    await expect(remove).toBeFocused();
    await expect(drawer.getByRole("button", { name: "Keyboard delete fixture", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(opener).toBeFocused();
    await expect(page.locator(".v4-cop-content")).not.toHaveAttribute("inert", "");
    await opener.press("Enter");
    await drawer.getByRole("button", { name: "Keyboard delete fixture", exact: true }).click();
    await expect(opener).toBeFocused();
    await expect(log).toContainText("Synthetic history");
    // A mobile-to-desktop resize must not leave the conversation inert.
    await opener.press("Enter");
    await expect(close).toBeFocused();
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.getByRole("navigation", { name: "Copilot", exact: true })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Message the Career Copilot" })).toBeFocused();
    await testInfo.attach("desktop-history-keyboard-restored", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.route("**/api/occ/chat", route => route.fulfill({ json: { intent: null, reply: "Focus on one clear example." } }));
    const input = page.getByRole("textbox", { name: "Message the Career Copilot" });
    await input.fill("What should I focus on?");
    await input.press("Enter");
    await expect(log).toContainText("Focus on one clear example.");
    await page.getByRole("button", { name: "Agent: Auto" }).click();
    await expect(page.getByRole("menu")).toBeVisible();
    const desktopAudit = await new AxeBuilder({ page }).include(".v4-cop-body")
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    await testInfo.attach("desktop-copilot-wcag.json", { body: JSON.stringify(desktopAudit, null, 2), contentType: "application/json" });
    expect(desktopAudit.violations, JSON.stringify(desktopAudit.violations, null, 2)).toEqual([]);
    await testInfo.attach("desktop-copilot-contrast", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
  });

  test("custom instructions survive document collection and follow-ups", async ({ page }, testInfo) => {
    const brief = "Write a friendly letter under 150 words";
    const requests: { guidance: { instruction: string; previousResult?: string } }[] = [];
    await page.route("**/api/ai/cover-letter", async route => {
      requests.push(route.request().postDataJSON());
      await route.fulfill({ json: { ok: true, raw: JSON.stringify({
        opening: "Letter version " + requests.length, body: ["I build Java services."], closing: "Thank you.", signoff: "Regards,",
      }) } });
    });
    await openCopilot(page);
    const send = page.getByRole("button", { name: "Send", exact: true });
    const input = page.getByRole("textbox", { name: "Message the Career Copilot" });
    await expect(send).toBeDisabled();
    await page.getByRole("button", { name: "Agent: Auto" }).click();
    await page.getByRole("menuitemradio", { name: /^Cover Letter/ }).click();
    await input.fill(brief);
    await send.click();
    await page.getByRole("button", { name: "Add CV", exact: true }).click();
    await page.getByPlaceholder("…or paste your CV text").fill("Jane Example\nSoftware Engineer\nWork Experience\nSoftware Engineer at Example Ltd\nSkills: Java and SQL");
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await page.getByRole("button", { name: "Add job description", exact: true }).click();
    await page.getByPlaceholder("…or paste the role's job description").fill("We are hiring a backend engineer. Responsibilities include Java services and database development.");
    expect(requests).toHaveLength(0);
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await expect(page.getByText("Letter version 1", { exact: true })).toBeVisible();
    expect(requests[0].guidance).toEqual({ instruction: brief });
    await input.fill("Make it shorter");
    await input.press("Enter");
    await expect(page.getByText("Letter version 2", { exact: true })).toBeVisible();
    expect(requests[1].guidance).toMatchObject({ instruction: "Make it shorter", previousInstruction: brief });
    expect(requests[1].guidance.previousResult).toContain("Letter version 1");
    await testInfo.attach("copilot-letter-followup", { body: await page.screenshot(), contentType: "image/png" });
    await page.getByRole("button", { name: "New chat", exact: true }).click();
    await expect(send).toBeDisabled();
    await expect(page.getByText("Letter version 2", { exact: true })).toHaveCount(0);
  });

  test("Simulate answers a custom perspective alongside measured coverage", async ({ page }, testInfo) => {
    const instruction = "What would a technical recruiter notice?";
    await page.route("**/api/occ/advise", async route => {
      expect(route.request().postDataJSON()).toMatchObject({ guidance: { instruction }, perspective: "simulation" });
      await route.fulfill({ json: { advice: { summary: "The CV mentions Java services." } } });
    });
    await openCopilot(page);
    await openContext(page);
    await page.getByPlaceholder("…or paste your CV text").fill("Jane Example\nWork Experience\nSoftware Engineer at Example Ltd\nSkills: Java and SQL");
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await openJob(page);
    await page.getByPlaceholder("…or paste the role's job description").fill("We are hiring a backend engineer. Responsibilities include Java services and database development.");
    await page.getByLabel("Save this job description with the chat").uncheck();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await page.getByRole("button", { name: "Agent: Auto" }).click();
    await page.getByRole("menuitemradio", { name: /^Simulate/ }).click();
    const box = page.getByRole("textbox", { name: "Message the Career Copilot" });
    await box.fill(instruction);
    await box.press("Enter");
    await expect(page.getByText("The CV mentions Java services.", { exact: true })).toBeVisible();
    await expect(page.locator(".occ4-thread").getByText(/% covered/)).toBeVisible();
    await page.getByRole("button", { name: "See the full simulation in Studio →" }).click();
    await expect(page.getByText(/This job description is temporary in Copilot/)).toBeVisible();
    await expect(page.getByText(/saves this unsaved draft as a new private CV/)).toBeVisible();
    await expect(page).toHaveURL(/\/app\/copilot$/);
    await expect(page.getByRole("button", { name: /(?:Copy|Switch) & open the full simulation/ })).toBeVisible();
    await testInfo.attach("temporary-job-studio-consent", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
  });

  test("full simulation can be reused and transferred across Studio and Copilot without a second paid request", async ({ page, db, e2eUser }, testInfo) => {
    const cv = { ...sampleCV, basics: { ...sampleCV.basics, summary: "My real experience in product design." } };
    const doc = await db.document.create({ data: { userId: e2eUser.id, title: "Benchmark CV", template: "aurora", data: JSON.parse(JSON.stringify(cv)) } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    const posting = "Senior product designer with research, accessibility and Kubernetes experience.";
    let requests = 0;
    await page.route("**/api/ai/simulate", async route => {
      expect(route.request().postDataJSON().jobDescription).toBe(posting);
      requests++;
      const ideal = { ...sampleCV, basics: { ...sampleCV.basics, fullName: "Ideal Candidate", title: `Benchmark ${requests}` }, skills: [...sampleCV.skills, { id: "new-skill", category: "Tools", items: ["Kubernetes"] }] };
      await route.fulfill({ json: { ok: true, raw: JSON.stringify(ideal) } });
    });
    await page.goto("/app/studio/simulate");
    const consent = page.getByRole("dialog", { name: "Cookie consent" });
    await consent.getByRole("button", { name: "Decline", exact: true }).click();
    await expect(consent).toBeHidden();
    await expect(page.getByText("Using: Benchmark CV", { exact: true })).toBeVisible();
    await page.getByPlaceholder("Paste the full job posting here.").fill(posting);
    await page.getByRole("button", { name: "Run simulation", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Biggest wins" })).toBeVisible();
    expect(requests).toBe(1);
    await page.getByRole("button", { name: "Copilot", exact: true }).click();
    await page.getByRole("button", { name: "Expand Copilot" }).click();
    await page.getByRole("button", { name: "Tools and attachments" }).click();
    await page.getByRole("menuitem", { name: "Use saved Studio CV" }).click();
    await expect(page.getByRole("complementary", { name: "Working CV preview" })).toContainText("Benchmark CV");
    await page.getByRole("button", { name: "Close preview", exact: true }).click();
    await openJob(page);
    await page.getByPlaceholder("…or paste the role's job description").fill(posting);
    await page.getByRole("button", { name: "Done", exact: true }).click();
    const composer = page.getByRole("textbox", { name: "Message the Career Copilot" });
    await composer.fill("Simulate fit");
    await composer.press("Enter");
    await expect(page.getByRole("button", { name: "Use Studio benchmark", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Use active Studio CV" })).toHaveCount(0);
    await page.getByRole("button", { name: "Use Studio benchmark", exact: true }).click();
    await expect(page.getByText("Full simulation benchmark", { exact: true })).toHaveCount(1);
    await expect(page.getByText(/synthetic ideal candidate for Benchmark 1/)).toBeVisible();
    expect(requests).toBe(1);
    await page.getByRole("button", { name: "Run full simulation", exact: true }).click();
    await expect(page.getByText(/synthetic ideal candidate for Benchmark 2/)).toBeVisible();
    expect(requests).toBe(2);
    const benchmarkRing = page.getByRole("img", { name: "80% match", exact: true }).last();
    await expect(benchmarkRing).toContainText("80%");
    await page.getByText("Full simulation benchmark", { exact: true }).last().scrollIntoViewIfNeeded();
    await testInfo.attach("copilot-full-benchmark-desktop", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 390, height: 844 });
    const open = page.getByRole("button", { name: "Open benchmark in Studio", exact: true }).last();
    await open.scrollIntoViewIfNeeded();
    await expect(open).toBeInViewport();
    await testInfo.attach("copilot-full-benchmark-mobile", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await open.click();
    // The chat works on Studio's own CV and job, so Studio already has the finished benchmark.
    await expect(page.getByText(/Opening this benchmark replaces the active simulation/)).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Biggest wins" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Benchmark 2", exact: true })).toBeVisible();
    expect(requests).toBe(2);
    expect((await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data).toMatchObject({ basics: { summary: cv.basics.summary, fullName: cv.basics.fullName } });
    expect(await db.document.count({ where: { userId: e2eUser.id } })).toBe(1);
  });

  test("the standalone job description feeds Simulate, which shows the ideal CV beside yours", async ({ page, db, e2eUser }, testInfo) => {
    const doc = await db.document.create({ data: { userId: e2eUser.id, title: "Ideal CV fixture", template: "aurora", data: JSON.parse(JSON.stringify(sampleCV)) } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    const posting = "Senior product designer. You will lead research, accessibility reviews and design systems work. Kubernetes experience is a plus. Figma, prototyping and accessibility are required for this design role.";
    await page.route("**/api/ai/simulate", route => route.fulfill({ json: { ok: true, raw: JSON.stringify({ ...sampleCV, basics: { ...sampleCV.basics, fullName: "Ideal Candidate" }, skills: [...sampleCV.skills, { id: "k8s", category: "Tools", items: ["Kubernetes"] }] }) } }));
    await page.goto("/app/studio/job");
    const consent = page.getByRole("dialog", { name: "Cookie consent" });
    await consent.getByRole("button", { name: "Decline", exact: true }).click();
    await expect(page.getByRole("navigation", { name: "Studio tools" }).getByRole("link", { name: "Job description" })).toHaveAttribute("aria-current", "page");
    await page.getByPlaceholder("Paste the full job posting here.").fill(posting);
    await expect(page.locator(".v4-jobdesc-terms")).toContainText("accessibility");
    await testInfo.attach("studio-job-description-desktop", { body: await page.screenshot({ animations: "disabled", fullPage: true }), contentType: "image/png" });
    await page.getByRole("navigation", { name: "Studio tools" }).getByRole("link", { name: "Simulate" }).click();
    await expect(page.getByPlaceholder("Paste the full job posting here.")).toHaveValue(posting);
    await page.getByRole("button", { name: "Run simulation", exact: true }).click();
    const ideal = page.getByRole("region", { name: "Ideal CV" });
    await expect(ideal.getByText("Ideal Candidate").first()).toBeVisible();
    await expect(ideal.getByText("Your CV", { exact: true })).toBeVisible();
    await expect(ideal.getByText("Kubernetes", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("group", { name: "Role in use" })).toContainText("words");
    await ideal.scrollIntoViewIfNeeded();
    await testInfo.attach("simulate-ideal-cv-desktop", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await ideal.getByRole("button", { name: "Ideal CV", exact: true }).click();
    await expect(ideal.getByText("Your CV", { exact: true })).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await ideal.scrollIntoViewIfNeeded();
    await testInfo.attach("simulate-ideal-cv-mobile", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    for (const tool of ["refine", "interview"]) {
      await page.goto(`/app/studio/${tool}`);
      await expect(page.getByRole("group", { name: "Role in use" }).getByRole("link", { name: "Open job description" })).toBeVisible();
      await page.setViewportSize({ width: 1440, height: 900 });
      await testInfo.attach(`studio-${tool}-desktop`, { body: await page.screenshot({ animations: "disabled", fullPage: true }), contentType: "image/png" });
      await page.setViewportSize({ width: 390, height: 844 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
      await testInfo.attach(`studio-${tool}-mobile`, { body: await page.screenshot({ animations: "disabled", fullPage: true }), contentType: "image/png" });
    }
  });

  test("Copilot exports the benchmark and previews a voice rewrite without replacing the CV", async ({ page, db, e2eUser }, testInfo) => {
    const original = "Developed Java payment services for clients.";
    const wording = "Developed payment services using Java for clients.";
    const cv = { ...sampleCV, basics: { ...sampleCV.basics, summary: original } };
    const doc = await db.document.create({ data: { userId: e2eUser.id, title: "Voice rewrite CV", template: "aurora", data: JSON.parse(JSON.stringify(cv)) } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    let simulations = 0, rewrites = 0;
    await page.route("**/api/ai/simulate", async route => {
      simulations++;
      await route.fulfill({ json: { ok: true, raw: JSON.stringify({ ...sampleCV, basics: { ...sampleCV.basics, title: "Payment Engineer" } }) } });
    });
    await page.route("**/api/ai/retone", async route => {
      rewrites++;
      expect(route.request().postDataJSON()).toMatchObject({ cv: { basics: { summary: original } }, tone: { label: "Technical" } });
      await route.fulfill({ json: { ok: true, raw: JSON.stringify({ title: "Unapproved headline", summary: wording, skills: [{ category: "Other", items: ["Invented skill"] }] }) } });
    });
    await page.goto("/app/studio");
    await page.getByRole("dialog", { name: "Cookie consent" }).getByRole("button", { name: "Decline", exact: true }).click();
    await expect(page.getByRole("region", { name: "CV preview", exact: true })).toContainText(original);
    await page.getByRole("button", { name: "Copilot", exact: true }).click();
    await page.getByRole("button", { name: "Expand Copilot" }).click();
    await page.getByRole("button", { name: "Tools and attachments" }).click();
    await page.getByRole("menuitem", { name: "Use saved Studio CV" }).click();
    await expect(page.locator("#copilot-cv-paper")).toContainText(original);
    await page.getByRole("button", { name: "Close preview", exact: true }).click();
    await openJob(page);
    await page.getByPlaceholder("…or paste the role's job description").fill("Backend engineer with Java payment services and relational database experience.");
    await page.getByRole("button", { name: "Done", exact: true }).click();
    const composer = page.getByRole("textbox", { name: "Message the Career Copilot" });
    await composer.fill("Simulate fit");
    await composer.press("Enter");
    await expect(page.getByRole("button", { name: "Run full simulation", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Use active Studio CV" })).toHaveCount(0);
    await page.getByRole("button", { name: "Run full simulation", exact: true }).click();
    const benchmark = page.locator(".or-rcard").filter({ has: page.getByText("Full simulation benchmark", { exact: true }) });
    await expect(benchmark.getByRole("button", { name: "Preview Technical rewrite" })).toBeVisible();
    await benchmark.getByRole("button", { name: "Gap report (PDF)", exact: true }).scrollIntoViewIfNeeded();
    await testInfo.attach("batch5-benchmark-desktop", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await benchmark.getByRole("button", { name: "Gap report (PDF)", exact: true }).scrollIntoViewIfNeeded();
    await expect(benchmark.getByRole("button", { name: "Gap report (PDF)", exact: true })).toBeInViewport();
    await testInfo.attach("batch5-benchmark-mobile", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 1440, height: 900 });

    // Capture the real print-ready document without invoking the system print dialog.
    await page.evaluate(() => {
      const open = window.open.bind(window);
      window.open = (...args) => { const popup = open(...args); if (popup) popup.print = () => undefined; return popup; };
    });
    const [report] = await Promise.all([page.waitForEvent("popup"), benchmark.getByRole("button", { name: "Gap report (PDF)", exact: true }).click()]);
    await expect(report.getByRole("heading", { name: "Gap report: Payment Engineer" })).toBeVisible();
    await expect(report.getByText(/not an employer or ATS assessment/)).toBeVisible();
    await report.close();
    expect(simulations).toBe(1);
    expect(rewrites).toBe(0);
    await benchmark.getByRole("button", { name: "Preview Technical rewrite" }).click();
    const preview = page.locator(".or-rcard").filter({ has: page.getByText("Tone rewrite — suggested edits", { exact: false }) });
    await expect(preview.getByRole("button", { name: "Apply 1 change", exact: true })).toBeVisible();
    await expect(page.locator(".occ4-head .occ4-pv-toggle")).toHaveAttribute("aria-pressed", "false");
    await page.locator(".occ4-head .occ4-pv-toggle").click();
    await expect(page.getByRole("complementary", { name: "Working CV preview" })).toBeVisible();
    await expect(page.locator("#copilot-cv-paper")).toContainText(original);
    await expect(preview).not.toContainText("Unapproved headline");
    await expect(preview).not.toContainText("Invented skill");
    await preview.getByRole("button", { name: "Apply 1 change", exact: true }).scrollIntoViewIfNeeded();
    await testInfo.attach("batch5-voice-review", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await preview.getByRole("button", { name: "Apply 1 change", exact: true }).click();
    await expect(page.locator("#copilot-cv-paper")).toContainText(original);
    expect((await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data).toEqual(cv);
    await page.getByRole("button", { name: "Approve and update Studio" }).click();
    await expect(page.locator("#copilot-cv-paper")).toContainText(wording);
    await expect(preview.locator(".occ4-applied")).toBeVisible();
    await expect.poll(async () => (await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data).toMatchObject({ basics: { summary: wording, title: cv.basics.title } });
    expect(rewrites).toBe(1);
    expect(simulations).toBe(1);
  });

  test("benchmark handoff rejects a stale linked job before saving an unsaved CV", async ({ page, db, e2eUser }, testInfo) => {
    const doc = await db.document.create({ data: { userId: e2eUser.id, title: "Keep Studio CV", template: "aurora", data: JSON.parse(JSON.stringify(sampleCV)) } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    const first = "Backend engineer experienced with Java, Kotlin, SQL and secure payment services.";
    const latest = first + " Experience with distributed systems is preferred.";
    const job = await db.workspaceJob.create({ data: { userId: e2eUser.id, description: first } });
    await page.goto("/app/studio");
    await page.getByRole("dialog", { name: "Cookie consent" }).getByRole("button", { name: "Decline", exact: true }).click();
    await expect(page.getByRole("region", { name: "CV preview", exact: true })).toContainText(sampleCV.basics.fullName);
    await page.getByRole("button", { name: "Copilot", exact: true }).click();
    await page.getByRole("button", { name: "Expand Copilot" }).click();
    await openContext(page);
    await page.getByPlaceholder("…or paste your CV text").fill("Jane Example\nSoftware Engineer\nWork Experience\nSoftware Engineer at Example Ltd\nSkills: Java and SQL");
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await openJob(page);
    const editor = page.getByRole("group", { name: "Job attachment" });
    const panel = editor.getByRole("region", { name: "Workspace job" });
    await panel.getByRole("button", { name: "Workspace job options" }).click();
    await panel.getByRole("button", { name: "Use saved workspace job" }).click();
    await expect(editor.getByPlaceholder("…or paste the role's job description")).toHaveValue(first);
    await editor.getByRole("button", { name: "Done", exact: true }).click();
    await expect(editor).toBeHidden();
    const composer = page.getByRole("textbox", { name: "Message the Career Copilot" });
    await composer.fill("Simulate fit");
    await composer.press("Enter");
    await expect(page.getByRole("button", { name: "See the full simulation in Studio →", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Use chat CV" })).toHaveCount(0);
    await page.getByRole("button", { name: "See the full simulation in Studio →", exact: true }).click();
    await expect(page.getByText("Open in Studio?", { exact: true })).toBeVisible();
    // Simulate another tab updating the canonical job after the consent card.
    await db.workspaceJob.update({ where: { id: job.id }, data: { description: latest, updatedAt: new Date(job.updatedAt.getTime() + 1000) } });
    await page.getByRole("button", { name: "Switch & open the full simulation", exact: true }).click();
    await expect(page.getByText(/The saved workspace job or linked application changed/)).toBeVisible();
    expect(await db.document.count({ where: { userId: e2eUser.id } })).toBe(1);
    expect((await db.user.findUniqueOrThrow({ where: { id: e2eUser.id } })).activeDocumentId).toBe(doc.id);
    await expect(page.locator(".occ4-head .occ4-pv-toggle")).toHaveAttribute("aria-pressed", "false");
    await page.locator(".occ4-head .occ4-pv-toggle").click();
    await expect(page.getByRole("complementary", { name: "Working CV preview" })).toBeVisible();
    await expect(page.locator("#copilot-cv-paper")).toContainText("Jane Example");
    await page.getByText(/The saved workspace job or linked application changed/).scrollIntoViewIfNeeded();
    await testInfo.attach("batch5-stale-job-handoff", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });

    await openJob(page);
    await editor.getByRole("button", { name: "Workspace job options" }).click();
    await panel.getByRole("button", { name: "Use saved workspace job" }).click();
    await panel.getByRole("button", { name: "Replace local job" }).click();
    await expect(editor.getByPlaceholder("…or paste the role's job description")).toHaveValue(latest);
    await editor.getByRole("button", { name: "Done", exact: true }).click();
    await expect(editor).toBeHidden();
    await composer.fill("Simulate fit");
    await composer.press("Enter");
    const simulationActions = page.getByRole("button", { name: "See the full simulation in Studio →", exact: true });
    await expect(simulationActions).toHaveCount(2);
    await expect(page.getByRole("button", { name: "Use chat CV" })).toHaveCount(0);
    await simulationActions.nth(1).click();
    const handoffActions = page.getByRole("button", { name: "Switch & open the full simulation", exact: true });
    await expect(handoffActions).toHaveCount(2);
    await handoffActions.nth(1).click();
    await expect(page).toHaveURL(/\/app\/studio\/simulate$/);
    await page.getByRole("button", { name: "Close Copilot" }).click();
    await expect(page.getByPlaceholder("Paste the full job posting here.")).toHaveValue(latest);
    expect(await db.document.count({ where: { userId: e2eUser.id } })).toBe(2);
    expect((await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data).toEqual(sampleCV);
  });

  test("Studio general CV review uses evidence-only approvals on the saved working CV", async ({ page, db, e2eUser }, testInfo) => {
    const original = "Developed Java payment services for clients.";
    const replacement = "Developed payment services using Java for clients.";
    const cv = { ...sampleCV, basics: { ...sampleCV.basics, summary: original } };
    const doc = await db.document.create({ data: { userId: e2eUser.id, title: "Review CV", template: "aurora", data: JSON.parse(JSON.stringify(cv)) } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    await page.route("**/api/occ/advise", async route => {
      expect(route.request().postDataJSON()).toMatchObject({ general: true, description: "", saveRun: false, useSavedProfile: false, guidance: { instruction: "Focus on clarity" } });
      await route.fulfill({ json: { advice: { summary: "Review fixture", nextSteps: [], disclaimer: "Verify recommendations.", recommendations: [{ requirement: "Clarity", assessment: "supported", cvEvidence: original, sampleWording: replacement, suggestion: "Rephrase the evidence.", question: null }] } } });
    });
    await page.goto("/app/studio");
    await page.getByRole("dialog", { name: "Cookie consent" }).getByRole("button", { name: "Decline", exact: true }).click();
    const preview = page.getByRole("region", { name: "CV preview", exact: true });
    await expect(preview).toContainText(original);
    await page.getByRole("button", { name: "Review CV", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Review Studio CV" });
    await dialog.getByLabel("Instructions (optional)").fill("Focus on clarity");
    await dialog.getByRole("button", { name: "Run CV review", exact: true }).click();
    await expect(dialog.getByText("Review fixture", { exact: true })).toBeVisible();
    expect((await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data).toMatchObject({ basics: { summary: original } });
    await expect(dialog.getByText("You can also ask to apply edits by number.")).toHaveCount(0);
    const modalBounds = await dialog.boundingBox();
    expect(modalBounds).not.toBeNull();
    expect(Math.abs(modalBounds!.x + modalBounds!.width / 2 - page.viewportSize()!.width / 2)).toBeLessThan(3);
    await testInfo.attach("studio-full-review-desktop", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(dialog.getByRole("button", { name: "Apply to my CV", exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Apply to my CV", exact: true }).scrollIntoViewIfNeeded();
    await testInfo.attach("studio-full-review-mobile", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await dialog.getByRole("button", { name: "Apply to my CV", exact: true }).click();
    await expect(dialog.getByText("Approved changes applied to your Studio CV.")).toBeVisible();
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(preview).toContainText(replacement);
    await expect.poll(async () => (await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data).toMatchObject({ basics: { summary: replacement } });
  });

  test("Studio Refine supports general scoped instructions and only applies approved changes", async ({ page, db, e2eUser }, testInfo) => {
    const original = "Developed Java payment services for clients.";
    const replacement = "Developed payment services using Java for clients.";
    const cv = { ...sampleCV, basics: { ...sampleCV.basics, summary: original } };
    const doc = await db.document.create({ data: { userId: e2eUser.id, title: "General refine CV", template: "aurora", data: JSON.parse(JSON.stringify(cv)) } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    await page.route("**/api/ai/refine", async route => {
      expect(route.request().postDataJSON()).toMatchObject({ general: true, jobDescription: "", guidance: { instruction: "Refine only the summary" }, cv: { basics: { summary: original } } });
      await route.fulfill({ json: { ok: true, raw: JSON.stringify({ summary: replacement }) } });
    });
    await page.goto("/app/studio/refine");
    await page.getByRole("dialog", { name: "Cookie consent" }).getByRole("button", { name: "Decline", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Refine your CV", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Preview CV", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Current CV preview" })).toContainText(original);
    await page.getByRole("button", { name: "Close CV preview", exact: true }).click();
    await page.getByLabel("Instructions (optional)").fill("Refine only the summary");
    await page.getByRole("button", { name: "Run Refine", exact: true }).click();
    await expect(page.getByRole("heading", { name: "1 change proposed", exact: true })).toBeVisible();
    expect((await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data).toMatchObject({ basics: { summary: original } });
    await testInfo.attach("studio-general-refine-desktop", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.getByRole("button", { name: "Apply 1 change", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Current CV preview" })).toContainText(replacement);
  });

  test("Studio Refine previews and applies only a formatted education field", async ({ page, db, e2eUser }, testInfo) => {
    const cv = structuredClone(sampleCV);
    cv.education = [{ id: "education-format", institution: "University", degree: "msc", details: "Studied distributed systems." }];
    const doc = await db.document.create({ data: { userId: e2eUser.id, title: "Scoped education", template: "aurora", data: JSON.parse(JSON.stringify(cv)) } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    await page.route("**/api/ai/refine", async route => {
      const body = route.request().postDataJSON();
      expect(body.scoped).toEqual({ mode: "format", evidence: "msc" });
      expect(body.cv).toBeUndefined();
      await route.fulfill({ json: { ok: true, raw: '{"value":"MSc"}' } });
    });
    await page.goto("/app/studio/refine");
    await page.getByRole("dialog", { name: "Cookie consent" }).getByRole("button", { name: "Decline", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Refine your CV", exact: true })).toBeVisible();
    await page.getByLabel("Instructions (optional)").fill("Format education University degree");
    await page.getByRole("button", { name: "Run Refine", exact: true }).click();
    await expect(page.getByRole("heading", { name: "1 change proposed", exact: true })).toBeVisible();
    await expect(page.locator(".v4-change")).toContainText("Education · University · Degree");
    await expect(page.locator(".v4-change .v4-was")).toHaveText("msc");
    await expect(page.locator(".v4-change .v4-now")).toHaveText("MSc");
    expect((await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data).toEqual(cv);
    await testInfo.attach("grounded-education-studio", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.getByRole("button", { name: "Apply 1 change", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Current CV preview" })).toContainText("MSc");
    const expected = structuredClone(cv);
    expected.education[0].degree = "MSc";
    await expect.poll(async () => (await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data).toEqual(expected);
  });

  test("in-chat interview retries exactly the failed feedback payload without another answer bubble", async ({ page }, testInfo) => {
    const requests: unknown[] = [];
    const answer = "I taught mathematics using practical examples and paired exercises.";
    const question = "How do you help students understand a difficult topic?";
    const focus = "Focus on teaching mathematics to beginners.";
    await page.route("**/api/occ/interview", async route => {
      const data = route.request().postDataJSON();
      expect(data.guidance).toEqual({ instruction: focus });
      if (data.mode === "question") {
        await route.fulfill({ json: { question: { question, focus: "Teaching approach", answerStarters: ["Give an example.", "Describe your approach."] } } });
      } else {
        requests.push(data);
        if (requests.length === 1) await route.fulfill({ status: 503, json: { error: "Feedback temporarily unavailable." } });
        else await route.fulfill({ json: { feedback: { strength: "You explained your approach.", improvement: "Add a real outcome.", example: null, followUp: "How did you check understanding?", betterWording: null, whyBetter: null } } });
      }
    });
    await openCopilot(page);
    await openContext(page);
    await page.getByPlaceholder("…or paste your CV text").fill("Jane Example\nWork Experience\nTeacher at Example School\nSkills: Mathematics and teaching");
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await openJob(page);
    await page.getByPlaceholder("…or paste the role's job description").fill("We are hiring a teacher. Responsibilities include mathematics lessons and curriculum planning.");
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await page.locator(".occ4-mode-btn").click();
    await page.getByRole("menuitemradio", { name: /Interview Coach/ }).click();
    await expect(page.getByText(question, { exact: true })).toHaveCount(0);
    await page.getByRole("textbox", { name: "Message the Career Copilot" }).fill(focus);
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.getByText(question, { exact: true })).toBeVisible();
    const box = page.getByRole("textbox", { name: "Message the Career Copilot" });
    await box.fill(answer);
    await box.press("Enter");
    await expect(page.getByText("Feedback temporarily unavailable.", { exact: true })).toBeVisible();
    await expect(box).toHaveValue(answer);
    const retry = page.getByRole("button", { name: "Retry feedback", exact: true });
    await expect(retry).toBeEnabled();
    await testInfo.attach("interview-feedback-retry", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await retry.click();
    await expect(page.getByText("You explained your approach.", { exact: false })).toBeVisible();
    await expect(retry).toHaveCount(0);
    expect(requests).toHaveLength(2);
    expect(requests[1]).toEqual(requests[0]);
    await expect(page.getByText(answer, { exact: true })).toHaveCount(1);
  });

  test("Interview Coach validates answers and cannot replay a stale next-question card", async ({ page }, testInfo) => {
    const job = "We are hiring a backend engineer. Responsibilities include Java services and database development.";
    const calls: Array<{ mode: string; turnIndex: number; description: string; cv?: string; general?: boolean }> = [];
    await page.route("**/api/occ/interview", async route => {
      const data = route.request().postDataJSON();
      calls.push(data);
      if (data.mode === "question") {
        await route.fulfill({ json: { question: { question: "Practice question " + calls.length, focus: "Engineering", answerStarters: ["Give an example.", "Describe your approach."] } } });
      } else {
        await route.fulfill({ json: { feedback: { strength: "Good evidence", improvement: "Add an outcome.", example: null, followUp: "What changed?", betterWording: null, whyBetter: null } } });
      }
    });
    await openCopilot(page);
    await openJob(page);
    await page.getByPlaceholder("…or paste the role's job description").fill(job);
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await page.getByRole("button", { name: "Agent: Auto" }).click();
    await page.getByRole("menuitemradio", { name: /Interview Coach/ }).click();
    const input = page.getByRole("textbox", { name: "Message the Career Copilot" });
    const send = page.getByRole("button", { name: "Send", exact: true });
    await send.click();
    await expect(page.getByText("Practice question 1", { exact: true })).toBeVisible();
    expect(calls[0]).toMatchObject({ mode: "question", description: job, turnIndex: 0 });
    expect(calls[0].cv).toBeUndefined();
    await input.fill("Too short");
    await expect(send).toBeDisabled();
    await expect(page.getByText("Write an answer of 20–4000 characters.", { exact: true })).toBeVisible();
    await input.press("Enter");
    await expect(input).toHaveValue("Too short");
    expect(calls).toHaveLength(1);
    await testInfo.attach("desktop-interview-answer-validation", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await input.fill("I developed Java services and worked with my team to test the changes.");
    await send.click();
    await expect(page.getByText("Good evidence", { exact: false })).toBeVisible();
    await expect(input).toHaveAttribute("placeholder", "Type Next question…");
    const previous = page.getByRole("button", { name: "Next question", exact: true }).first();
    await input.fill("A new unrelated instruction");
    await expect(send).toBeDisabled();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(input).toBeInViewport();
    await testInfo.attach("mobile-interview-continuation", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await input.fill("Next question");
    await send.click();
    await expect(page.getByText("Practice question 3", { exact: true })).toBeVisible();
    expect(calls[2]).toMatchObject({ mode: "question", turnIndex: 1, description: job });
    await previous.click();
    await expect(page.getByText("This interview step is no longer active.", { exact: false })).toBeVisible();
    expect(calls).toHaveLength(3);
    await page.getByRole("button", { name: "Remove job description" }).click();
    await expect(input).toHaveAttribute("placeholder", "Practise an interview");
    await send.click();
    await expect(page.getByText("Practice question 4", { exact: true })).toBeVisible();
    expect(calls[3]).toMatchObject({ mode: "question", turnIndex: 0, description: "", general: true });
    expect(calls[3].cv).toBeUndefined();
  });

  test("numbered edits require approval and undo leaves both saved versions intact", async ({ page }, testInfo) => {
    const original = "Developed Java payment services for clients.";
    const replacement = "Developed payment services using Java for clients.";
    const bullet = "Built reports for customers using SQL.";
    const item = (cvEvidence: string, sampleWording: string) => ({
      requirement: "Clarity", assessment: "supported", cvEvidence, sampleWording, suggestion: "Rephrase the evidence.", question: null,
    });
    await page.route("**/api/occ/advise", route => route.fulfill({ json: { advice: {
      summary: "Review fixture", nextSteps: [], disclaimer: "Verify recommendations.", recommendations: [
        item(original, replacement), item("Java payment services", "Payment services using Java"),
        item("Built SQL reports for customers.", bullet),
      ],
    } } }));
    await openCopilot(page);
    const input = page.getByRole("textbox", { name: "Message the Career Copilot" });
    const send = async (value: string) => { await input.fill(value); await input.press("Enter"); };
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await openContext(page);
    await page.getByPlaceholder("…or paste your CV text").fill("Jane Example\nSoftware Engineer\nSummary\n" + original + "\nWork Experience\nSoftware Engineer at Example Ltd\n- Built SQL reports for customers.\nSkills: Java and SQL");
    await button("Done").click();
    await send("Save as a new version");
    const saved = page.locator(".or-rcard__head").filter({ hasText: "Saved to your library" });
    await expect(saved).toHaveCount(1);
    await send("Review my CV");
    await expect(page.locator(".occ4-number")).toHaveCount(3);
    await send("Apply 1 and 2");
    await expect(page.getByText(/couldn’t apply that selection/)).toBeVisible();
    await send("Apply the first and third recommendations");
    const confirmation = page.getByRole("region", { name: "Confirm CV changes" });
    await expect(confirmation).toContainText(replacement);
    await expect(confirmation).toContainText(bullet);
    await expect(page.locator(".occ4-applied")).toHaveCount(0);
    for (const [device, width, height] of [["desktop", 1440, 900], ["mobile", 390, 844]] as const) {
      await page.setViewportSize({ width, height });
      await expect(button("Apply to draft")).toBeInViewport();
      await testInfo.attach(device + "-edit-confirmation", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    }
    await confirmation.getByRole("button", { name: "Cancel" }).click();
    await expect(confirmation).toHaveCount(0);
    await page.setViewportSize({ width: 1440, height: 900 });
    await send("Apply 1 and 3");
    await button("Apply to draft").click();
    await expect(page.locator("#copilot-cv-paper")).toContainText(replacement);
    await expect(page.locator(".occ4-applied")).toHaveCount(2);
    await button("Compare").click();
    const panel = page.getByRole("complementary", { name: "Working CV preview" });
    await expect(panel.getByText(/only in this chat’s draft/)).toBeVisible();
    await expect(panel.locator(".or-diff__new").first()).toHaveText(replacement);
    await button("Back to CV").click();
    await expect(panel.locator(".occ4-version-diff")).toHaveCount(0);
    await button("Save as new version").click();
    await expect(saved).toHaveCount(2);
    await send("Compare versions");
    await expect(page.getByText("Original and working draft")).toBeVisible();
    await expect(page.getByText("These changes are saved in your library.")).toBeVisible();
    await send("Undo");
    await expect(page.locator("#copilot-cv-paper")).toContainText(original);
    await expect(page.locator(".occ4-applied")).toHaveCount(0);
    await button("Close preview").click();
    await button("Tools and attachments").click();
    await page.getByRole("menuitem", { name: "Choose from library" }).click();
    await page.getByText("Compare saved versions").click();
    const versions = page.locator(".occ4-versions");
    await expect(versions.locator(".or-diff__old").first()).toHaveText(original);
    await expect(versions.locator(".or-diff__new").first()).toHaveText(replacement);
    await versions.getByLabel("Before").selectOption("0");
    await expect(versions).toContainText("Choose two different versions.");
  });

  test("review approval rejects partial and unsupported evidence and stale edits", async ({ page }, testInfo) => {
    const original = "Developed Java payment services for clients.";
    const replacement = "Developed payment services using Java for clients.";
    const edited = "Developed Java payment services and Kafka workflows for clients.";
    await page.route("**/api/occ/advise", async route => {
      expect(route.request().postDataJSON().guidance.instruction).toBe("Review my CV for backend development");
      await route.fulfill({ json: { advice: {
        summary: "Review fixture", nextSteps: [], disclaimer: "Verify recommendations.",
        recommendations: [
          { requirement: "Supported wording", assessment: "supported", cvEvidence: original, sampleWording: replacement, suggestion: "Rephrase the evidence.", question: null },
          { requirement: "Partial wording", assessment: "supported", cvEvidence: "Java payment services", sampleWording: "Payment services using Java", suggestion: "Partial evidence only.", question: null },
          { requirement: "Unsupported wording", assessment: "needs-clarification", cvEvidence: original, sampleWording: replacement, suggestion: "Clarify the evidence.", question: null },
        ],
      } } });
    });
    await openCopilot(page);
    await openContext(page);
    await page.getByPlaceholder("…or paste your CV text").fill("Jane Example\nSoftware Engineer\nSummary\n" + original + "\nWork Experience\nSoftware Engineer at Example Ltd\nSkills: Java and SQL");
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await openJob(page);
    await page.getByPlaceholder("…or paste the role's job description").fill("We are hiring a backend engineer. Responsibilities include Java services and database development.");
    await page.getByRole("button", { name: "Done", exact: true }).click();
    const composer = page.getByRole("textbox", { name: "Message the Career Copilot" });
    await composer.fill("Review my CV for backend development");
    await composer.press("Enter");
    const apply = page.getByRole("button", { name: "Apply to my CV", exact: true });
    await expect(apply).toHaveCount(1);
    for (const name of ["Refine my CV", "Simulate fit", "Practise an interview"]) {
      await expect(page.locator(".occ4-thread").getByRole("button", { name, exact: true })).toBeVisible();
    }
    await page.locator(".occ4-head .occ4-pv-toggle").click();
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    // Identify the field by its stable accessible label, not mutable textarea content.
    const field = page.getByRole("textbox", { name: "Professional summary", exact: true });
    await expect(field).toHaveCount(1);
    await expect(field).toHaveValue(original);
    await field.fill(edited);
    await field.blur();
    await apply.click();
    await expect(page.getByRole("alert").filter({ hasText: "Your draft has changed" })).toBeVisible();
    await expect(field).toHaveValue(edited);
    await expect(page.locator(".occ4-applied")).toHaveCount(0);
    await testInfo.attach("review-stale-approval", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
  });

  test("one-bullet Refine and explicit append preserve the linked Studio CV", async ({ page, db, e2eUser }, testInfo) => {
    test.setTimeout(60_000);
    const cv = structuredClone(sampleCV);
    cv.experience = [{ id: "scoped-e1", company: "Example", role: "Engineer", highlights: [
      "Built reports using SQL.", "Developed payment services using Java.", "Maintained existing services.",
    ] }];
    const doc = await db.document.create({ data: { userId: e2eUser.id, title: "Scoped edits", template: "aurora", data: JSON.parse(JSON.stringify(cv)) } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    let requests = 0;
    await page.route("**/api/ai/refine", async route => {
      requests++;
      expect(route.request().postDataJSON().cv.experience[0].highlights).toEqual(["Developed payment services using Java."]);
      await route.fulfill({ json: { ok: true, raw: JSON.stringify({ summary: "Unrequested summary", experience: [{ ref: 0, highlights: ["Developed Java payment services."] }] }) } });
    });
    await page.goto("/app/studio");
    await page.getByRole("dialog", { name: "Cookie consent" }).getByRole("button", { name: "Decline", exact: true }).click();
    const paper = page.getByRole("region", { name: "CV preview", exact: true });
    await expect(paper).toContainText(cv.experience[0].highlights[0]);
    await page.getByRole("button", { name: "Copilot", exact: true }).click();
    const panel = page.getByRole("complementary", { name: "Career Copilot" });
    const input = panel.getByRole("textbox", { name: "Message the Career Copilot" });
    const ask = async (value: string) => { await input.fill(value); await input.press("Enter"); };
    await ask("Improve Example bullet 2");
    await panel.getByRole("button", { name: "Use active Studio CV" }).click();
    await expect(panel.getByRole("log", { name: "Conversation messages" })).toContainText("Refine — suggested edits");
    const apply = panel.getByRole("button", { name: "Apply 1 change", exact: true });
    await expect(apply).toBeVisible();
    await expect(panel.locator(".occ4-rec .or-diff__old")).toHaveText("Developed payment services using Java.");
    await expect(panel.locator(".occ4-rec .or-diff__new")).toHaveText("Developed Java payment services.");
    await apply.click();
    const approval = panel.getByRole("region", { name: "Confirm CV changes" });
    await expect(approval).toContainText("Experience · Example · bullet 2");
    await expect(approval.locator(".or-diff__old")).toHaveText("Developed payment services using Java.");
    await expect(approval.locator(".or-diff__new")).toHaveText("Developed Java payment services.");
    expect((await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data).toEqual(cv);
    await testInfo.attach("scoped-bullet-review-desktop", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await approval.getByRole("button", { name: "Approve and update Studio" }).click();
    const expected = structuredClone(cv);
    expected.experience[0].highlights[1] = "Developed Java payment services.";
    await expect.poll(async () => (await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data).toEqual(expected);
    await expect(paper).toContainText(expected.experience[0].highlights[1]);
    await ask("Add bullet to Example: Automated build checks.");
    await expect(approval.locator(".or-diff__old")).toHaveText("Not present");
    await expect(approval.locator(".or-diff__new")).toHaveText("Automated build checks.");
    await page.setViewportSize({ width: 390, height: 844 });
    await testInfo.attach("scoped-item-append-preview-mobile", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 1280, height: 900 });
    await approval.getByRole("button", { name: "Approve and update Studio" }).click();
    expected.experience[0].highlights.push("Automated build checks.");
    await expect.poll(async () => (await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data).toEqual(expected);
    await expect(paper).toContainText("Automated build checks.");
    await expect(panel.locator(".occ4-applied")).toHaveCount(1);
    expect(requests).toBe(1);
    expect(await db.documentRevision.count({ where: { documentId: doc.id, source: "copilot" } })).toBe(2);
    await page.setViewportSize({ width: 390, height: 844 });
    await testInfo.attach("scoped-bullet-append-mobile", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
  });

  test("explicit entry lifecycle requires approval and preserves unrelated Studio content", async ({ page, db, e2eUser }, testInfo) => {
    test.setTimeout(60_000);
    const cv = structuredClone(sampleCV);
    cv.skills = [
      { id: "lifecycle-backend", category: "Backend", items: ["Java", "Java", "Kotlin"] },
      { id: "lifecycle-tools", category: "Tools", items: ["Kotlin", "Git"] },
      { id: "lifecycle-other", category: "Other", items: ["SQL"] },
    ];
    const doc = await db.document.create({ data: { userId: e2eUser.id, title: "Entry lifecycle", template: "aurora", data: JSON.parse(JSON.stringify(cv)) } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    await page.goto("/app/studio");
    await page.getByRole("dialog", { name: "Cookie consent" }).getByRole("button", { name: "Decline", exact: true }).click();
    await expect(page.getByRole("region", { name: "CV preview", exact: true })).toContainText(cv.basics.fullName);
    await page.getByRole("button", { name: "Copilot", exact: true }).click();
    const panel = page.getByRole("complementary", { name: "Career Copilot" });
    const input = panel.getByRole("textbox", { name: "Message the Career Copilot" });
    const approval = panel.getByRole("region", { name: "Confirm CV changes" });
    const ask = async (value: string) => { await input.fill(value); await input.press("Enter"); };
    const read = async () => (await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data;
    const approve = async () => { await approval.getByRole("button", { name: "Approve and update Studio" }).click(); await expect(approval).toHaveCount(0); };
    await ask("Deduplicate skills in Backend");
    await panel.getByRole("button", { name: "Use active Studio CV" }).click();
    await expect(approval).toContainText("remove exact duplicates");
    expect(await read()).toEqual(cv);
    await approval.getByRole("button", { name: "Cancel", exact: true }).click();
    expect(await read()).toEqual(cv);
    await ask("Deduplicate skills in Backend");
    await expect(approval).toContainText("remove exact duplicates");
    await approve();
    const expected = structuredClone(cv);
    expected.skills[0].items = ["Java", "Kotlin"];
    await expect.poll(read).toEqual(expected);
    await ask("Merge skill group Tools into Backend");
    await expect(approval).toContainText("Merge skill groups");
    await approve();
    expected.skills[0].items.push("Git");
    expected.skills.splice(1, 1);
    await expect.poll(read).toEqual(expected);
    await ask("Add project: Portfolio | Creator");
    await expect(approval).toContainText("Add Project · Portfolio");
    await expect(approval.locator(".or-diff__old")).toHaveText("Not present");
    await testInfo.attach("scoped-entry-create-desktop", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await approve();
    await expect.poll(async () => (await read() as unknown as typeof cv).projects).toHaveLength(cv.projects.length + 1);
    const created = (await read() as unknown as typeof cv).projects.at(-1)!;
    expect(created).toEqual({ id: expect.any(String), name: "Portfolio", role: "Creator", highlights: [] });
    expected.projects.push(created);
    expect(await read()).toEqual(expected);
    await ask("Remove project Portfolio");
    await expect(approval).toContainText("Remove Project · Portfolio");
    await expect(approval.locator(".or-diff__new")).toHaveText("Removed");
    await approve();
    expected.projects.pop();
    await expect.poll(read).toEqual(expected);
    expect(await db.documentRevision.count({ where: { documentId: doc.id, source: "copilot" } })).toBe(4);
  });

  test("grounded achievement drafting asks for facts, rejects fabrication and appends only on approval", async ({ page, db, e2eUser }, testInfo) => {
    test.setTimeout(60_000);
    const cv = structuredClone(sampleCV);
    cv.experience = [{ id: "evidence-e1", company: "Example", role: "Engineer", highlights: ["Built reports using SQL.", "Maintained systems."] }];
    cv.certifications = [{ id: "evidence-cert", name: "aws certified developer", issuer: "AWS" }];
    const doc = await db.document.create({ data: { userId: e2eUser.id, title: "Grounded achievement", template: "aurora", data: JSON.parse(JSON.stringify(cv)) } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    const evidence = "I reduced build time by 30% using Java.";
    const command = "Draft bullet for Example: " + evidence;
    let requests = 0;
    await page.route("**/api/ai/refine", async route => {
      const body = route.request().postDataJSON();
      requests++;
      expect(body.cv).toBeUndefined();
      expect(body.jobDescription).toBe("");
      expect(body.guidance).toBeUndefined();
      expect(body.scoped).toEqual(requests < 3 ? { mode: "achievement", evidence } : { mode: "format", evidence: "aws certified developer" });
      await route.fulfill({ json: { ok: true, raw: JSON.stringify({ value: requests === 1 ? "Reduced build time by 50% using Java." : requests === 2 ? "Reduced build time by 30% using Java." : "AWS Certified Developer" }) } });
    });
    await page.goto("/app/studio");
    await page.getByRole("dialog", { name: "Cookie consent" }).getByRole("button", { name: "Decline", exact: true }).click();
    const paper = page.getByRole("region", { name: "CV preview", exact: true });
    await expect(paper).toContainText(cv.experience[0].highlights[0]);
    await page.getByRole("button", { name: "Copilot", exact: true }).click();
    const panel = page.getByRole("complementary", { name: "Career Copilot" });
    const input = panel.getByRole("textbox", { name: "Message the Career Copilot" });
    const ask = async (value: string) => { await input.fill(value); await input.press("Enter"); };
    const read = async () => (await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data;
    const approval = panel.getByRole("region", { name: "Confirm CV changes" });
    await ask("Draft bullet for Example");
    await panel.getByRole("button", { name: "Use active Studio CV" }).click();
    await expect(panel.getByRole("log")).toContainText("your confirmed facts");
    expect(requests).toBe(0);
    await ask(command);
    await expect(panel.getByRole("log")).toContainText("No safe improvement was returned");
    expect(await read()).toEqual(cv);
    await ask(command);
    const apply = panel.getByRole("button", { name: "Apply 1 change", exact: true });
    await expect(apply).toBeVisible();
    await expect(panel.getByRole("log")).toContainText("Your confirmed facts: " + evidence);
    await expect(panel.locator(".occ4-rec .or-diff__new")).toHaveText("Reduced build time by 30% using Java.");
    await apply.click();
    await expect(approval.locator(".or-diff__old")).toHaveText("Not present");
    await expect(approval.locator(".or-diff__new")).toHaveText("Reduced build time by 30% using Java.");
    expect(await read()).toEqual(cv);
    await testInfo.attach("grounded-achievement-desktop", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await approval.getByRole("button", { name: "Approve and update Studio" }).click();
    const expected = structuredClone(cv);
    expected.experience[0].highlights.push("Reduced build time by 30% using Java.");
    await expect.poll(read).toEqual(expected);
    await expect(panel.locator(".occ4-applied")).toHaveCount(1);
    await ask("Format certification aws certified developer name");
    await expect(apply).toBeVisible();
    await apply.click();
    await expect(approval.locator(".or-diff__old")).toHaveText("aws certified developer");
    await expect(approval.locator(".or-diff__new")).toHaveText("AWS Certified Developer");
    await page.setViewportSize({ width: 390, height: 844 });
    await testInfo.attach("grounded-certification-mobile", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 1280, height: 900 });
    await approval.getByRole("button", { name: "Approve and update Studio" }).click();
    expected.certifications[0].name = "AWS Certified Developer";
    await expect.poll(read).toEqual(expected);
    expect(requests).toBe(3);
    expect(await db.documentRevision.count({ where: { documentId: doc.id, source: "copilot" } })).toBe(2);
  });

  test("a request to add facts to a pasted bullet edits that bullet instead of attaching a CV", async ({ page, db, e2eUser }, testInfo) => {
    const bullet = "Engineered parcel booking workflows by replacing sequential address lookups with concurrent processing, achieving approximately 310 ms across 40 benchmark executions.";
    const addition = "Reduced API latency by 27% for booking creation and sorting";
    const merged = "Engineered parcel booking workflows by replacing sequential address lookups with concurrent processing, reduced API latency by 27% for booking creation and sorting, achieving approximately 310 ms across 40 benchmark executions.";
    const cv = structuredClone(sampleCV);
    cv.experience = [{ id: "augment-e1", company: "Northwind", role: "Engineer", highlights: ["Led API design reviews.", bullet] }];
    const doc = await db.document.create({ data: { userId: e2eUser.id, title: "Bullet addition", template: "aurora", data: JSON.parse(JSON.stringify(cv)) } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    let requests = 0;
    await page.route("**/api/ai/refine", async route => {
      requests++;
      expect(route.request().postDataJSON().scoped).toEqual({ mode: "augment", evidence: bullet, addition });
      await route.fulfill({ json: { ok: true, raw: JSON.stringify({ value: merged }) } });
    });
    await page.goto("/app/studio");
    await page.getByRole("dialog", { name: "Cookie consent" }).getByRole("button", { name: "Decline", exact: true }).click();
    await page.getByRole("button", { name: "Copilot", exact: true }).click();
    const panel = page.getByRole("complementary", { name: "Career Copilot" });
    const input = panel.getByRole("textbox", { name: "Message the Career Copilot" });
    const read = async () => (await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data;
    await input.fill(`I want to change the bulletin on Northwind experience to include "${addition}"\n\n${bullet}`);
    await input.press("Enter");
    await expect(panel.getByRole("button", { name: "Attach", exact: true })).toHaveCount(0);
    await panel.getByRole("button", { name: "Use active Studio CV" }).click();
    const apply = panel.getByRole("button", { name: "Apply 1 change", exact: true });
    await expect(apply).toBeVisible();
    await expect(panel.getByRole("log")).toContainText("Your confirmed facts: " + addition);
    await apply.click();
    const approval = panel.getByRole("region", { name: "Confirm CV changes" });
    await expect(approval.locator(".or-diff__old")).toHaveText(bullet);
    await expect(approval.locator(".or-diff__new")).toHaveText(merged);
    await expect(approval.locator(".or-diff__new ins")).toContainText(["API latency by 27%"]);
    expect(await panel.getByRole("log").locator(".or-msg--user .or-msg__bubble").first().innerText()).toContain(`"\n\n${bullet}`);
    expect(await read()).toEqual(cv);
    await testInfo.attach("bullet-addition-desktop", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole("button", { name: "Approve and update Studio" })).toBeInViewport();
    await page.waitForTimeout(1000);
    await testInfo.attach("bullet-addition-mobile", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 1280, height: 900 });
    await approval.getByRole("button", { name: "Approve and update Studio" }).click();
    const expected = structuredClone(cv);
    expected.experience[0].highlights[1] = merged;
    await expect.poll(read).toEqual(expected);
    expect(requests).toBe(1);
  });

  test("a passive \"include X instead of Y\" request replaces the words after approval", async ({ page, db, e2eUser }, testInfo) => {
    const old = "replacing sequential address lookups with concurrent processing, eliminating execution bottlenecks and reaching an average API response time of approximately 310 ms across 40 benchmark executions";
    const next = "Reduced API latency by 27% for booking creation requests containing parcels sorting by running parallel address checks.";
    const bullet = `Engineered high-performance parcel booking workflows by ${old}.`;
    const cv = structuredClone(sampleCV);
    cv.experience = [{ id: "swap-e1", company: "Northwind", role: "Engineer", highlights: ["Led API design reviews.", "Mentored engineers.", bullet] }];
    const doc = await db.document.create({ data: { userId: e2eUser.id, title: "Bullet swap", template: "aurora", data: JSON.parse(JSON.stringify(cv)) } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    await page.goto("/app/studio");
    await page.getByRole("dialog", { name: "Cookie consent" }).getByRole("button", { name: "Decline", exact: true }).click();
    await page.getByRole("button", { name: "Copilot", exact: true }).click();
    const panel = page.getByRole("complementary", { name: "Career Copilot" });
    const input = panel.getByRole("textbox", { name: "Message the Career Copilot" });
    const read = async () => (await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data;
    await input.fill(`The bulletin 3 below under Northwind should be edited to include "${next}" instead of "${old}" ${bullet}`);
    await input.press("Enter");
    await panel.getByRole("button", { name: "Use active Studio CV" }).click();
    const approval = panel.getByRole("region", { name: "Confirm CV changes" });
    const updated = "Engineered high-performance parcel booking workflows and reduced API latency by 27% for booking creation requests containing parcels sorting by running parallel address checks.";
    await expect(approval.locator(".or-diff__new")).toHaveText(updated);
    expect(await read()).toEqual(cv);
    await testInfo.attach("bullet-swap-desktop", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole("button", { name: "Approve and update Studio" })).toBeInViewport();
    await page.waitForTimeout(1000);
    await testInfo.attach("bullet-swap-mobile", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 1280, height: 900 });
    await approval.getByRole("button", { name: "Approve and update Studio" }).click();
    const expected = structuredClone(cv);
    expected.experience[0].highlights[2] = updated;
    await expect.poll(read).toEqual(expected);
  });

  test("interpreted edits retain the proposal through a correction and wait for approval", async ({ page, db, e2eUser }, testInfo) => {
    test.skip(process.env.NEXT_PUBLIC_ORIRE_INTENT_INTERPRETER !== "true", "Requires the interpreter build");
    const cv = structuredClone(sampleCV);
    const old = "benchmarking 310 ms across 40 executions";
    const value = "Reduced API latency by 27%.";
    cv.experience = [{ id: "intent-one", company: "Northwind", role: "Engineer", highlights: [
      "Built reports.", "Mentored engineers.", `Engineered delivery workflows by ${old}.`,
    ] }];
    const doc = await db.document.create({ data: { userId: e2eUser.id, title: "Interpreter", template: "aurora", data: JSON.parse(JSON.stringify(cv)) } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    const read = async () => (await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data;
    const calls: string[] = [];
    await page.route("**/api/occ/chat", async route => {
      const body = route.request().postDataJSON();
      expect(body.interpreter).toBe(true);
      calls.push(body.message);
      const op = { section: "experience", action: "replace", name: "Northwind", position: 3 };
      if (calls.length === 1) return route.fulfill({ json: { kind: "edit", transition: "start", operations: [{ ...op, from: old, value }] } });
      expect(JSON.parse(body.task).proposed[0]).toContain("27%");
      return route.fulfill({ json: { kind: "edit", transition: "correct", operations: [{ ...op, from: "27%", value: "31%" }] } });
    });
    await page.goto("/app/studio");
    await page.getByRole("dialog", { name: "Cookie consent" }).getByRole("button", { name: "Decline", exact: true }).click();
    await page.getByRole("button", { name: "Copilot", exact: true }).click();
    const panel = page.getByRole("complementary", { name: "Career Copilot" });
    const input = panel.getByRole("textbox", { name: "Message the Career Copilot" });
    const approval = panel.getByRole("region", { name: "Confirm CV changes" });
    await input.fill(`For Northwind's third point I'd rather have ${value} Drop the bit about ${old}.`);
    await input.press("Enter");
    await panel.getByRole("button", { name: "Use active Studio CV" }).click();
    await expect(approval.locator(".or-diff__new")).toContainText("27%");
    await input.fill("Actually, that should be 31%");
    await input.press("Enter");
    await expect(approval.locator(".or-diff__new")).toHaveText("Engineered delivery workflows and reduced API latency by 31%.");
    expect(await read()).toEqual(cv);
    await testInfo.attach("intent-review", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 390, height: 844 });
    const mobile = page.getByRole("dialog", { name: "Career Copilot" });
    const approve = mobile.getByRole("button", { name: "Approve and update Studio" });
    await expect(approve).toBeInViewport();
    await expect(mobile.getByRole("textbox", { name: "Message the Career Copilot" })).toBeInViewport();
    await testInfo.attach("intent-review-mobile", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await approve.click();
    cv.experience[0].highlights[2] = "Engineered delivery workflows and reduced API latency by 31%.";
    await expect.poll(read).toEqual(cv);
    expect(calls).toHaveLength(2);
  });

  test("interpreted clarifications keep the bullet and task until the edit is proposed", async ({ page, db, e2eUser }) => {
    test.skip(process.env.NEXT_PUBLIC_ORIRE_INTENT_INTERPRETER !== "true", "Requires the interpreter build");
    await db.entitlement.updateMany({ where: { userId: e2eUser.id }, data: { plan: "pro" } });
    const cv = structuredClone(sampleCV);
    const original = "Built a mobile application serving 1000 users.";
    cv.experience = [{ id: "clarify-one", company: "Fabrikam", role: "Engineer", highlights: ["Built reports.", original] }];
    const doc = await db.document.create({ data: { userId: e2eUser.id, title: "Clarify", template: "aurora", data: JSON.parse(JSON.stringify(cv)) } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    const op = { section: "experience", action: "replace", name: "Fabrikam", position: 2 };
    const replies = [
      // No match on purpose: opens the CV picker, then explains what the bullet says.
      { kind: "edit", transition: "start", operations: [{ ...op, from: "5000 users", value: "millions of user" }] },
      { kind: "clarify", transition: "start", text: "For Fabrikam bullet 2, keep 1000 users or replace it?" },
      // Mislabelled "start": the target is only named in the first message.
      { kind: "edit", transition: "start", operations: [{ ...op, from: "1000 users", value: "millions of users" }] },
    ];
    const bodies: { cv: string; task?: string }[] = [];
    await page.route("**/api/occ/chat", async route => {
      bodies.push(route.request().postDataJSON());
      await route.fulfill({ json: replies[bodies.length - 1] });
    });
    await page.goto("/app/studio");
    await page.getByRole("dialog", { name: "Cookie consent" }).getByRole("button", { name: "Decline", exact: true }).click();
    await page.getByRole("button", { name: "Copilot", exact: true }).click();
    const panel = page.getByRole("complementary", { name: "Career Copilot" });
    const input = panel.getByRole("textbox", { name: "Message the Career Copilot" });
    await input.fill("Improve the second bulletin under Fabrikam to capture it as supporting millions of user");
    await input.press("Enter");
    await panel.getByRole("button", { name: "Use active Studio CV" }).click();
    await expect(panel.getByText(`It currently says: “${original}”`)).toBeVisible();
    await input.fill("Replace it");
    await input.press("Enter");
    await expect(panel.getByText("For Fabrikam bullet 2, keep 1000 users or replace it?")).toBeVisible();
    await input.fill("Replace it with support for millions of users");
    await input.press("Enter");
    const approval = panel.getByRole("region", { name: "Confirm CV changes" });
    await expect(approval.locator(".or-diff__new")).toHaveText("Built a mobile application serving millions of users.");
    for (const body of bodies.slice(1)) {
      expect(body.cv).toContain(original);
      expect(JSON.parse(body.task!).turns[0]).toContain("Fabrikam");
    }
    expect((await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data).toEqual(cv);
  });

  test("interpreted rewrites require a metered Refine and never treat yes as approval", async ({ page, db, e2eUser }) => {
    test.skip(process.env.NEXT_PUBLIC_ORIRE_INTENT_INTERPRETER !== "true", "Requires the interpreter build");
    await db.entitlement.updateMany({ where: { userId: e2eUser.id }, data: { plan: "pro" } });
    const cv = structuredClone(sampleCV);
    const original = "We designed and delivered high performance delivery workflows.";
    cv.experience = [{ id: "rewrite-one", company: "Example", role: "Engineer", highlights: [original] }];
    const doc = await db.document.create({ data: { userId: e2eUser.id, title: "Rewrite", template: "aurora", data: JSON.parse(JSON.stringify(cv)) } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    const requests: string[] = [];
    await page.route("**/api/occ/chat", async route => {
      const { message } = route.request().postDataJSON();
      requests.push(message);
      await route.fulfill({ json: requests.length === 1
        ? { kind: "edit", transition: "start", operations: [{ section: "experience", action: "rewrite", name: "Example", position: 1 }] }
        : { kind: "tool", transition: "continue", tool: "show-proposal" } });
    });
    // The E2E identity receives a trial token. The route test covers the Pro debit.
    let refineCalls = 0;
    await page.route("**/api/ai/refine", async route => {
      refineCalls++;
      const body = route.request().postDataJSON();
      expect(body.runToken).toBeTruthy();
      expect(body.scoped).toMatchObject({ mode: "polish", evidence: original });
      await route.fulfill({ json: { ok: true, raw: JSON.stringify({ value: "Delivered high performance delivery workflows." }) } });
    });
    await page.goto("/app/studio");
    await page.getByRole("dialog", { name: "Cookie consent" }).getByRole("button", { name: "Decline", exact: true }).click();
    await page.getByRole("button", { name: "Copilot", exact: true }).click();
    const input = page.getByRole("textbox", { name: "Message the Career Copilot" });
    await input.fill("The first Example point feels wordy. Tighten it up.");
    await input.press("Enter");
    await page.getByRole("button", { name: "Use active Studio CV" }).click();
    const prepare = page.getByRole("button", { name: "Prepare edits · 1 refine" });
    await expect(prepare).toBeVisible();
    expect(refineCalls).toBe(0);
    await prepare.click();
    await expect(page.getByRole("region", { name: "Confirm CV changes" })).toBeVisible();
    await input.fill("yes do that");
    await input.press("Enter");
    await expect(page.getByText("Review the pending action below. Nothing has been applied.")).toBeVisible();
    expect(refineCalls).toBe(1);
    expect((await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data).toEqual(cv);
  });

  test("interpreted requests fall back only on outage and local undo bypasses the reply limit", async ({ page }) => {
    test.skip(process.env.NEXT_PUBLIC_ORIRE_INTENT_INTERPRETER !== "true", "Requires the interpreter build");
    let calls = 0;
    await page.route("**/api/occ/chat", async route => {
      calls++;
      await route.fulfill(calls === 1 ? { status: 503, json: { code: "interpreter-unavailable" } }
        : { status: 402, json: { code: "no-runs" } });
    });
    await openCopilot(page);
    const input = page.getByRole("textbox", { name: "Message the Career Copilot" });
    await input.fill("Change my summary to Building reliable payment systems.");
    await input.press("Enter");
    await expect(page.getByText(/Limited mode:/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Add CV", exact: true })).toBeVisible();
    await input.fill("What next?");
    await input.press("Enter");
    await expect(page.getByText("You've used your Copilot replies")).toBeVisible();
    await input.fill("Undo");
    await input.press("Enter");
    await expect(page.getByText("Undo", { exact: true })).toBeVisible();
    expect(calls).toBe(2);
  });

  test("guided target clarification accepts natural evidence and preserves other jobs", async ({ page, db, e2eUser }, testInfo) => {
    test.setTimeout(60_000);
    const cv = structuredClone(sampleCV);
    cv.experience = [
      { id: "guided-e1", company: "Example", role: "Engineer", highlights: ["Built reports."] },
      { id: "guided-e2", company: "Example", role: "Lead", highlights: ["Maintained systems."] },
    ];
    const doc = await db.document.create({ data: { userId: e2eUser.id, title: "Guided edit", template: "aurora", data: JSON.parse(JSON.stringify(cv)) } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    const evidence = "I developed payment services using Java.";
    let calls = 0;
    await page.route("**/api/ai/refine", async route => {
      calls++;
      expect(route.request().postDataJSON().scoped).toEqual({ mode: "achievement", evidence });
      expect(route.request().postDataJSON().cv).toBeUndefined();
      await route.fulfill({ json: { ok: true, raw: JSON.stringify({ value: "Developed Java payment services." }) } });
    });
    await page.goto("/app/studio");
    await page.getByRole("dialog", { name: "Cookie consent" }).getByRole("button", { name: "Decline", exact: true }).click();
    await expect(page.getByRole("region", { name: "CV preview", exact: true })).toContainText("Built reports.");
    await page.getByRole("button", { name: "Copilot", exact: true }).click();
    const panel = page.getByRole("complementary", { name: "Career Copilot" });
    const input = panel.getByRole("textbox", { name: "Message the Career Copilot" });
    const ask = async (value: string) => { await input.fill(value); await input.press("Enter"); };
    const read = async () => (await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data;
    await ask("Draft bullet for Example");
    await panel.getByRole("button", { name: "Use active Studio CV" }).click();
    const targets = panel.getByRole("region", { name: "Choose edit target" });
    await expect(targets.getByRole("button", { name: /Example · Engineer/ })).toBeVisible();
    await expect(targets.getByRole("button", { name: /Example · Lead/ })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await testInfo.attach("guided-edit-target-mobile", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 1280, height: 900 });
    await targets.getByRole("button", { name: /Example · Lead/ }).click();
    await expect(panel.getByRole("region", { name: "Provide achievement facts" })).toContainText("Example · Lead");
    expect(calls).toBe(0);
    await testInfo.attach("guided-edit-evidence-desktop", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await ask(evidence);
    await panel.getByRole("button", { name: "Apply 1 change", exact: true }).click();
    const approval = panel.getByRole("region", { name: "Confirm CV changes" });
    await expect(approval.locator(".or-diff__new")).toHaveText("Developed Java payment services.");
    expect(await read()).toEqual(cv);
    await approval.getByRole("button", { name: "Approve and update Studio" }).click();
    const expected = structuredClone(cv);
    expected.experience[1].highlights.push("Developed Java payment services.");
    await expect.poll(read).toEqual(expected);
    expect(calls).toBe(1);
    expect(await db.documentRevision.count({ where: { documentId: doc.id, source: "copilot" } })).toBe(1);
  });

  test("grouped scoped edits skip individual operations and review near duplicates before removal", async ({ page, db, e2eUser }, testInfo) => {
    test.setTimeout(60_000);
    const cv = structuredClone(sampleCV);
    cv.experience = [{ id: "batch-e1", company: "Example", role: "Engineer", highlights: ["Built a Java payment service.", "Built Java payment service.", "Maintained systems."] }];
    cv.skills = [{ id: "batch-skills", category: "Backend", items: ["Java"] }];
    const doc = await db.document.create({ data: { userId: e2eUser.id, title: "Grouped edits", template: "aurora", data: JSON.parse(JSON.stringify(cv)) } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    let calls = 0;
    const evidence = "I built an accessible editor.";
    await page.route("**/api/ai/refine", async route => {
      calls++;
      expect(route.request().postDataJSON().scoped).toEqual({ mode: "achievement", evidence });
      await route.fulfill({ json: { ok: true, raw: JSON.stringify({ value: "Built an accessible editor." }) } });
    });
    await page.goto("/app/studio");
    await page.getByRole("dialog", { name: "Cookie consent" }).getByRole("button", { name: "Decline", exact: true }).click();
    await expect(page.getByRole("region", { name: "CV preview", exact: true })).toContainText(cv.basics.fullName);
    await page.getByRole("button", { name: "Copilot", exact: true }).click();
    const panel = page.getByRole("complementary", { name: "Career Copilot" });
    const input = panel.getByRole("textbox", { name: "Message the Career Copilot" });
    const ask = async (value: string) => { await input.fill(value); await input.press("Enter"); };
    const read = async () => (await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data;
    const approval = panel.getByRole("region", { name: "Confirm CV changes" });
    await ask("Edit list:\nSet summary to Payment engineer.\nAdd skill to Backend: Kotlin\nDraft bullet for Example: " + evidence);
    await panel.getByRole("button", { name: "Use active Studio CV" }).click();
    const prepare = panel.getByRole("region", { name: "Prepare edit list" });
    await expect(prepare).toContainText("Uses 1 monthly refine");
    expect(calls).toBe(0);
    await prepare.getByRole("button", { name: "Generate suggestions" }).click();
    await expect(panel.getByRole("log")).toContainText("Scoped edits — review changes");
    const items = panel.locator(".occ4-rec");
    await expect(items).toHaveCount(3);
    await items.nth(1).getByRole("button", { name: "Accepted" }).click();
    await panel.getByRole("button", { name: "Apply 2 changes", exact: true }).click();
    await expect(approval.locator(".or-diff__new")).toHaveText(["Payment engineer.", "Built an accessible editor."]);
    expect(await read()).toEqual(cv);
    await page.setViewportSize({ width: 390, height: 844 });
    await testInfo.attach("grouped-edit-approval-mobile", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 1280, height: 900 });
    await approval.getByRole("button", { name: "Approve and update Studio" }).click();
    const expected = structuredClone(cv);
    expected.basics.summary = "Payment engineer.";
    expected.experience[0].highlights.push("Built an accessible editor.");
    await expect.poll(read).toEqual(expected);
    await expect(items.nth(1).getByRole("button", { name: "Skipped" })).toBeVisible();
    expect(await db.documentRevision.count({ where: { documentId: doc.id, source: "copilot" } })).toBe(1);
    await ask("Find similar bullets in Example");
    const choices = panel.getByRole("region", { name: "Choose edit target" });
    await expect(choices).toContainText("Possible duplicate");
    await testInfo.attach("near-duplicate-review-desktop", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    expect(await read()).toEqual(expected);
    await choices.getByRole("button", { name: /Keep 1:/ }).click();
    await expect(approval.locator(".or-diff__old")).toHaveText("Built Java payment service.");
    await expect(approval.locator(".or-diff__new")).toHaveText("Removed");
    await approval.getByRole("button", { name: "Approve and update Studio" }).click();
    expected.experience[0].highlights.splice(1, 1);
    await expect.poll(read).toEqual(expected);
    expect(calls).toBe(1);
    expect(await db.documentRevision.count({ where: { documentId: doc.id, source: "copilot" } })).toBe(2);
  });

  test("full CV Refine applies only accepted changes and refuses stale proposals", async ({ page }, testInfo) => {
    const original = "Developed Java payment services for clients.";
    const replacement = "Developed payment services using Java for clients.";
    const edited = "Developed Java payment services and Kafka workflows for clients.";
    let runs = 0;
    await page.route("**/api/ai/refine", async route => {
      const { cv } = route.request().postDataJSON();
      runs++;
      expect(cv.basics.summary).toBe(runs === 1 ? original : replacement);
      await route.fulfill({ json: {
        ok: true,
        raw: JSON.stringify({ title: "Java Software Engineer", summary: runs === 1 ? replacement : original }),
      } });
    });
    await openCopilot(page);
    await openContext(page);
    await page.getByPlaceholder("…or paste your CV text").fill("Jane Example\nSoftware Engineer\nSummary\n" + original + "\nWork Experience\nSoftware Engineer at Example Ltd\nSkills: Java and SQL");
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await openJob(page);
    await page.getByPlaceholder("…or paste the role's job description").fill("We are hiring a backend engineer. Responsibilities include Java services and database development.");
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await page.getByRole("button", { name: "Agent: Auto" }).click();
    await page.getByRole("menuitemradio", { name: /^Refine/ }).click();
    expect(runs).toBe(0);
    const refine = page.getByRole("button", { name: "Send", exact: true });
    await refine.click();
    const cards = page.locator(".or-rcard").filter({ has: page.getByText("Refine — tailored to the JD", { exact: false }) });
    const first = cards.nth(0);
    await expect(first).toBeVisible();
    const headline = first.locator(".occ4-rec").filter({ has: page.getByText("Headline", { exact: true }) });
    await headline.getByRole("button", { name: "Accepted", exact: true }).click();
    await expect(headline.getByRole("button", { name: "Skipped", exact: true })).toHaveAttribute("aria-pressed", "false");
    await first.getByRole("button", { name: /^Apply 1 change$/ }).click();
    await expect(first.locator(".occ4-applied")).toBeVisible();
    await expect(page.locator("#copilot-cv-paper")).toContainText(replacement);
    await expect(page.locator("#copilot-cv-paper")).not.toContainText("Java Software Engineer");
    await page.getByRole("textbox", { name: "Message the Career Copilot" }).fill("Only rewrite my summary");
    await refine.click();
    const second = cards.nth(1);
    await expect(second).toBeVisible();
    await expect(second.getByText("Headline", { exact: true })).toHaveCount(0);
    await expect(second.getByRole("button", { name: "Apply 1 change", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    const field = page.getByRole("textbox", { name: "Professional summary", exact: true });
    await expect(field).toHaveValue(replacement);
    await field.fill(edited);
    await field.blur();
    await second.getByRole("button", { name: /^Apply [12] changes?$/ }).click();
    await expect(second.getByRole("alert")).toContainText("Your draft has changed");
    await expect(second.locator(".occ4-applied")).toHaveCount(0);
    await expect(field).toHaveValue(edited);
    await expect(page.locator("#copilot-cv-paper")).toContainText(edited);
    expect(runs).toBe(2);
    await testInfo.attach("refine-stale-approval", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
  });

  test("locked interview practice separates billing from plan comparison", async ({ page, db, e2eUser }, testInfo) => {
    // The default E2E identity always displays Career usage, regardless of entitlement.
    const user = { ...e2eUser, id: `free-${e2eUser.id}`, email: `free-${e2eUser.email}` };
    await db.user.create({ data: { ...user, emailVerified: new Date() } });
    try {
      await addSessionCookie(page.context(), user);
      await openCopilot(page);
      await expect(page.getByTitle(/Copilot replies left/)).toBeVisible();
      await page.getByRole("button", { name: "Agent: Auto" }).click();
      await page.getByRole("menuitemradio", { name: /Interview Coach/ }).click();
      await page.getByRole("button", { name: "Send", exact: true }).click();
      await expect(page.getByRole("link", { name: "Upgrade to Pro" })).toHaveAttribute("href", "/app/plan");
      const compare = page.getByRole("link", { name: "Compare plans" });
      await expect(compare).toHaveAttribute("href", "/app/plan/compare");
      await testInfo.attach("plan-actions-desktop", { body: await page.screenshot(), contentType: "image/png" });
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(compare).toBeVisible();
      await testInfo.attach("plan-actions-mobile", { body: await page.screenshot(), contentType: "image/png" });
      await compare.click();
      await expect(page.getByRole("region", { name: "Pricing" })).toBeVisible();
    } finally {
      await db.user.delete({ where: { id: user.id } });
    }
  });

  test("plan page shows the account, not a pricing grid", async ({ page, db, e2eUser }, testInfo) => {
    const user = { ...e2eUser, id: `free-${e2eUser.id}`, email: `free-${e2eUser.email}` };
    await db.user.create({ data: { ...user, emailVerified: new Date() } });
    try {
      await addSessionCookie(page.context(), user);
      await page.goto("/app/plan");
      const consent = page.getByRole("dialog", { name: "Cookie consent" });
      await consent.getByRole("button", { name: "Decline", exact: true }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Plan & billing" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Free", exact: true })).toBeVisible();
      const stats = page.locator(".v4-account-stats");
      await expect(stats).toContainText("0 of 3");
      await expect(stats).toContainText("0 of 2");
      await expect(stats).toContainText("Locked");
      await expect(page.getByRole("button", { name: "Upgrade to Pro · $9/month" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Switch to Career", exact: true })).toBeVisible();
      await expect(page.getByRole("link", { name: /Upgrade to Pro|Compare plans/ })).toHaveCount(0);
      await expect(page.locator(".plan-grid")).toHaveCount(0);
      await expect(page.getByText("Invoices")).toHaveCount(0);
      await testInfo.attach("plan-account-desktop", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(page.getByRole("button", { name: "Upgrade to Pro · $9/month" })).toBeVisible();
      await testInfo.attach("plan-account-mobile", { body: await page.screenshot({ animations: "disabled", fullPage: true }), contentType: "image/png" });
    } finally {
      await db.user.delete({ where: { id: user.id } });
    }
  });

  test("when the plan's replies are used up the chat says so instead of failing", async ({ page }) => {
    await page.route("**/api/occ/chat", (route) =>
      route.fulfill({ status: 402, json: { error: "You've used all 2 Copilot replies.", code: "no-runs" } }));
    await openCopilot(page);
    await page.getByRole("textbox", { name: "Message the Career Copilot" }).fill("What should I focus on this week?");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.getByText("You've used your Copilot replies")).toBeVisible();
    const compare = page.getByRole("link", { name: "Compare plans" });
    await expect(compare).toBeVisible();
    await expect(compare).toHaveAttribute("href", "/app/plan/compare");
  });

  test("a pending reply stays in its original chat and the keyboard can start a clean chat afterward", async ({ page }) => {
    let releaseReply!: () => void;
    const pendingReply = new Promise<void>((resolve) => { releaseReply = resolve; });
    await page.route("**/api/occ/chat", async (route) => {
      await pendingReply;
      await route.fulfill({ json: { intent: null, reply: "This reply belongs to the original chat." } });
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await openCopilot(page);
    const box = page.getByRole("textbox", { name: "Message the Career Copilot" });
    const newChat = page.getByRole("button", { name: "New chat", exact: true });
    try {
      await box.fill("What should I focus on this week?");
      await box.press("Enter");
      await page.getByRole("button", { name: "Conversations", exact: true }).click();
      await expect(newChat).toBeDisabled();
      await expect(box).toBeDisabled();
    } finally {
      releaseReply();
    }
    const reply = page.getByText("This reply belongs to the original chat.");
    await expect(reply).toBeVisible();
    await expect(newChat).toBeEnabled();
    await newChat.press("Enter");
    await expect(reply).toHaveCount(0);
    await expect(box).toBeEnabled();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.setViewportSize({ width: 320, height: 720 });
    await expect(page.getByRole("button", { name: "Sign out" })).toBeInViewport({ ratio: 1 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  });

  test("saved history locks navigation during loading and retains a chat on deletion failure", async ({ page, db, e2eUser }, testInfo) => {
    const chat = await db.occConversation.create({ data: { userId: e2eUser.id, title: "History isolation fixture", messages: { create: { sequence: 0, sender: "OCC", text: "Private saved response" } } } });
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/api/occ/conversations/" + chat.id, async route => {
      if (route.request().method() === "GET") {
        await gate;
        await route.continue();
      } else {
        await route.fulfill({ status: 503, json: { error: "Temporary failure" } });
      }
    });
    await openCopilot(page);
    const saved = page.getByRole("button", { name: /^History isolation fixture/ });
    const newChat = page.getByRole("button", { name: "New chat", exact: true });
    const composer = page.getByRole("textbox", { name: "Message the Career Copilot" });
    try {
      await saved.click();
      await expect(newChat).toBeDisabled();
      await expect(composer).toBeDisabled();
    } finally { release(); }
    await expect(page.getByText("Private saved response")).toBeVisible();
    await expect(newChat).toBeEnabled();
    await expect(saved).toHaveText("History isolation fixture");
    await expect(saved).toHaveCSS("white-space", "nowrap");
    await expect(saved).toHaveCSS("text-overflow", "ellipsis");
    const row = page.getByRole("listitem").filter({ has: saved });
    const rowHeight = await row.evaluate(el => el.clientHeight);
    await page.getByRole("button", { name: "Delete History isolation fixture" }).click();
    await expect(page.getByRole("button", { name: "Delete", exact: true })).toBeVisible();
    expect(await row.evaluate(el => el.clientHeight)).toBe(rowHeight);
    await page.getByRole("button", { name: "Keep chat" }).click();
    await expect(saved).toBeVisible();
    await page.getByRole("button", { name: "Delete History isolation fixture" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Could not delete this conversation" })).toBeVisible();
    await expect(saved).toBeVisible();
    expect(await db.occConversation.count({ where: { id: chat.id } })).toBe(1);
    await testInfo.attach("history-delete-failure", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.unroute("**/api/occ/conversations/" + chat.id);
    await page.getByRole("button", { name: "Delete History isolation fixture" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(saved).toHaveCount(0);
    await expect.poll(() => db.occConversation.count({ where: { id: chat.id } })).toBe(0);
  });

  test("a lost first-save acknowledgement retries without duplicate history", async ({ page, db, e2eUser }, testInfo) => {
    await page.route("**/api/occ/chat", route => route.fulfill({ json: { intent: null, reply: "Keep the first saved reply." } }));
    let intercepted = false;
    await page.route("**/api/occ/conversations", async route => {
      if (route.request().method() !== "POST" || intercepted) return route.continue();
      intercepted = true;
      const response = await route.fetch();
      expect(response.status()).toBe(201);
      await route.fulfill({ status: 503, json: { error: "Simulated lost acknowledgement" } });
    });
    await openCopilot(page);
    await page.getByRole("textbox", { name: "Message the Career Copilot" }).fill("What should I focus on?");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    const retry = page.getByRole("button", { name: "Retry save", exact: true });
    await expect(retry).toBeVisible({ timeout: 10000 });
    expect(await db.occConversation.count({ where: { userId: e2eUser.id } })).toBe(1);
    const recovered = nextSave(page);
    await retry.click();
    expect(await (await recovered).json()).toMatchObject({ saved: true });
    await expect(retry).toHaveCount(0);
    expect(await db.occConversation.count({ where: { userId: e2eUser.id } })).toBe(1);
    await testInfo.attach("first-save-recovery", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
  });

  test("lost append acknowledgement recovers on reconnect and flushes queued work without repeating AI", async ({ page, db, e2eUser }, testInfo) => {
    const chat = await db.occConversation.create({ data: {
      userId: e2eUser.id, title: "Reconnect recovery chat", composerMode: "auto", historyStart: 0,
      messages: { create: [{ sequence: 0, sender: "you", text: "Original question" }, { sequence: 1, sender: "OCC", text: "Original reply" }] },
    } });
    let calls = 0;
    await page.route("**/api/occ/chat", route => route.fulfill({ json: { intent: null, reply: "Recovery reply " + (++calls) } }));
    const attempts: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/api/occ/conversations", async route => {
      if (route.request().method() !== "POST") return route.continue();
      attempts.push(route.request().postData()!);
      if (attempts.length === 1) {
        const response = await route.fetch();
        expect(response.status()).toBe(200);
        return route.fulfill({ status: 503, json: { error: "Acknowledgement lost" } });
      }
      if (attempts.length === 2) await gate;
      await route.continue();
    });
    try {
      await openCopilot(page);
      await page.getByRole("button", { name: "Reconnect recovery chat", exact: true }).click();
      await expect(page.getByText("Original reply", { exact: true })).toBeVisible();
      const box = page.getByRole("textbox", { name: "Message the Career Copilot" });
      await box.fill("First follow-up");
      await box.press("Enter");
      await expect(page.getByText("Recovery reply 1", { exact: true })).toBeVisible();
      const retry = page.getByRole("button", { name: "Retry save", exact: true });
      await expect(retry).toBeVisible({ timeout: 10000 });
      await page.context().setOffline(true);
      expect(await db.occMessage.count({ where: { conversationId: chat.id } })).toBe(4);
      await box.fill("Second follow-up");
      for (const [device, width, height] of [["desktop", 1440, 900], ["mobile", 390, 844]] as const) {
        await page.setViewportSize({ width, height });
        await expect(retry).toBeInViewport();
        await expect(box).toBeInViewport();
        await expect(box).toHaveValue("Second follow-up");
        await testInfo.attach(device + "-append-recovery", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.context().setOffline(false);
      await expect.poll(() => attempts.length).toBe(2);
      expect(attempts[1]).toBe(attempts[0]);
      await box.press("Enter");
      await expect(page.getByText("Recovery reply 2", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "New chat", exact: true }).click();
      await box.fill("Draft in another chat");
      release();
      await expect.poll(() => db.occMessage.findMany({
        where: { conversationId: chat.id }, orderBy: { sequence: "asc" }, select: { text: true },
      }), { timeout: 10000 }).toEqual([
        { text: "Original question" }, { text: "Original reply" },
        { text: "First follow-up" }, { text: "Recovery reply 1" },
        { text: "Second follow-up" }, { text: "Recovery reply 2" },
      ]);
      expect(attempts).toHaveLength(3);
      expect(calls).toBe(2);
      expect(JSON.parse(attempts[2]).appendFrom).toBe(4);
      expect(JSON.parse(attempts[2]).appendKey).not.toBe(JSON.parse(attempts[0]).appendKey);
      await expect(box).toHaveValue("Draft in another chat");
      await expect(page.getByText("Recovery reply 2", { exact: true })).toHaveCount(0);
      expect(await db.occConversationAppendReceipt.count({ where: { conversationId: chat.id } })).toBe(2);
      // A receipt cannot advance a stale writer past a later successful append.
      expect((await page.request.post("/api/occ/conversations", { data: JSON.parse(attempts[0]) })).status()).toBe(409);
      expect((await page.request.delete("/api/occ/conversations/" + chat.id)).status()).toBe(200);
      expect(await db.occConversationAppendReceipt.count({ where: { conversationId: chat.id } })).toBe(0);
    } finally { release(); await page.context().setOffline(false); }
  });

  test("privacy deletion in another tab hides cached history and blocks an in-flight save", async ({ page, db, e2eUser }, testInfo) => {
    const chat = await db.occConversation.create({ data: { userId: e2eUser.id, title: "Cross-tab privacy fixture", messages: { create: { sequence: 0, sender: "OCC", text: "Private cross-tab history" } } } });
    const other = await page.context().newPage();
    let release!: () => void;
    let arrived!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const started = new Promise<void>(resolve => { arrived = resolve; });
    await page.route("**/api/occ/chat", route => route.fulfill({ json: { intent: null, reply: "Pending private response" } }));
    await page.route("**/api/occ/conversations", async route => {
      if (route.request().method() === "POST") { arrived(); await gate; }
      await route.continue();
    });
    try {
      await openCopilot(page);
      await page.getByRole("button", { name: /^Cross-tab privacy fixture/ }).click();
      await expect(page.getByText("Private cross-tab history")).toBeVisible();
      await page.getByRole("textbox", { name: "Message the Career Copilot" }).fill("What is next?");
      await page.getByRole("button", { name: "Send", exact: true }).click();
      await started;
      await other.goto("/app/copilot");
      const otherConsent = other.getByRole("dialog", { name: "Cookie consent" });
      if (await otherConsent.isVisible()) await otherConsent.getByRole("button", { name: "Decline", exact: true }).click();
      await other.getByRole("button", { name: "Delete Cross-tab privacy fixture", exact: true }).click();
      await other.getByRole("button", { name: "Delete", exact: true }).click();
      await expect(other.getByRole("button", { name: /^Cross-tab privacy fixture/ })).toHaveCount(0);
      await expect(page.getByText("Private cross-tab history")).toHaveCount(0);
      await expect(page.getByText("Pending private response")).toHaveCount(0);
      release();
      await expect(page.getByRole("textbox", { name: "Message the Career Copilot" })).toBeEnabled();
      await expect(page.getByRole("button", { name: /^Cross-tab privacy fixture/ })).toHaveCount(0);
      expect(await db.occConversation.count({ where: { id: chat.id } })).toBe(0);
      await testInfo.attach("cross-tab-privacy-deletion", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    } finally { release(); await other.close(); }
  });

  test("long chats append past 100 messages, preserve earlier rows and reject stale positions", async ({ page, db, e2eUser }, testInfo) => {
    const url = "/api/occ/conversations";
    const chat = await db.occConversation.create({ data: {
      userId: e2eUser.id, title: "Long career chat", composerMode: "auto", historyStart: 0,
      messages: { create: Array.from({ length: 100 }, (_, sequence) => ({
        sequence, sender: sequence % 2 ? "OCC" : "you",
        text: sequence === 0 ? "Original question" : "Turn " + sequence + " " + "A experiência em pagamentos e a colaboração entre equipas. ".repeat(10),
      })) },
    } });
    const first = await db.occMessage.findFirstOrThrow({ where: { conversationId: chat.id, sequence: 0 } });
    const requestHistory: string[][] = [];
    await page.route("**/api/occ/chat", async route => {
      requestHistory.push(route.request().postDataJSON().history.map((m: { text: string }) => m.text));
      await route.fulfill({ json: { intent: null, reply: "Follow-up reply " + requestHistory.length } });
    });
    await openCopilot(page);
    const open = page.getByRole("button", { name: "Long career chat", exact: true });
    const input = page.getByRole("textbox", { name: "Message the Career Copilot" });
    const latestResponse = page.waitForResponse(r => r.url().endsWith(url + "/" + chat.id) && r.request().method() === "GET");
    await open.click();
    const latest = await (await latestResponse).json();
    expect(latest.window).toEqual({ start: 60, total: 100, nextBefore: 60 });
    expect(latest.conversation.messages).toHaveLength(40);
    await expect(page.getByText("Original question", { exact: true })).toHaveCount(0);
    const save = nextSave(page);
    await input.fill("What should I prioritise this week?");
    await input.press("Enter");
    await expect(page.getByText("Follow-up reply 1", { exact: true })).toBeVisible();
    await input.fill("Unsent follow-up");
    const response = await save;
    const payload = response.request().postDataJSON();
    expect(payload.appendFrom).toBe(100);
    expect(payload.turns.map((t: { text: string }) => t.text)).toEqual(["What should I prioritise this week?", "Follow-up reply 1"]);
    expect(requestHistory[0]).toHaveLength(CHAT_HISTORY_TURNS);
    expect(requestHistory[0][0]).toMatch(new RegExp(`^Turn ${100 - CHAT_HISTORY_TURNS} `));
    await expect(input).toHaveValue("Unsent follow-up");
    await expect(input).toBeFocused();
    for (const [device, width, height] of [["desktop", 1440, 900], ["mobile", 390, 844]] as const) {
      await page.setViewportSize({ width, height });
      await expect(page.getByRole("button", { name: "Load earlier messages" })).toBeInViewport();
      await testInfo.attach(device + "-paged-history", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    const expectedUpdatedAt = (await response.json()).updatedAt;
    // Exact keyed replay is acknowledged without inserting any new messages.
    const replay = await page.request.post(url, { data: payload });
    expect(replay.status()).toBe(200);
    expect(await replay.json()).toMatchObject({ id: chat.id, updatedAt: expectedUpdatedAt, saved: true });
    expect((await page.request.post(url, { data: { ...payload, title: "Tampered replay" } })).status()).toBe(409);
    expect((await page.request.post(url, { data: { ...payload, appendKey: undefined } })).status()).toBe(409);
    expect((await page.request.post(url, { data: { ...payload, expectedUpdatedAt } })).status()).toBe(409);
    expect((await page.request.post(url, { data: { ...payload, expectedUpdatedAt, appendFrom: undefined, appendKey: undefined } })).status()).toBe(409);
    expect(await db.occMessage.count({ where: { conversationId: chat.id } })).toBe(102);
    const historyUrl = url + "/" + chat.id;
    const stale = await page.request.get(historyUrl, { params: { before: "60", version: chat.updatedAt.toISOString() } });
    expect(stale.status()).toBe(409);
    expect((await page.request.get(historyUrl, { params: { before: "-1", version: expectedUpdatedAt } })).status()).toBe(400);
    expect((await page.request.get(url + "/missing-chat", { params: { before: "60", version: expectedUpdatedAt } })).status()).toBe(404);
    await page.reload();
    await open.click();
    await expect(page.getByText("Follow-up reply 1", { exact: true })).toHaveCount(1);
    const older = page.getByRole("button", { name: "Load earlier messages" });
    await expect(page.getByText("Original question", { exact: true })).toHaveCount(0);
    await page.route("**/api/occ/conversations/" + chat.id + "?before=*", route => route.fulfill({ status: 503, json: {} }), { times: 1 });
    await older.click();
    await expect(page.getByRole("alert").filter({ hasText: "Could not load earlier messages" })).toBeVisible();
    await older.click();
    await expect(page.getByText(/^Turn 22 /)).toHaveCount(1);
    await expect(page.getByText("Original question", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Follow-up reply 1", { exact: true })).toBeInViewport();
    await older.click();
    await expect(page.getByText("Original question", { exact: true })).toHaveCount(1);
    await expect(older).toHaveCount(0);
    await expect(page.getByText(/^Turn 22 /)).toHaveCount(1);
    const again = nextSave(page);
    await input.fill("How should I prepare?");
    await input.press("Enter");
    await expect(page.getByText("Follow-up reply 2", { exact: true })).toBeVisible();
    expect((await again).request().postDataJSON().appendFrom).toBe(102);
    expect(requestHistory[1].at(-1)).toBe("Follow-up reply 1");
    expect(await db.occMessage.count({ where: { conversationId: chat.id } })).toBe(104);
    expect(await db.occMessage.findUnique({ where: { id: first.id } })).toEqual(first);
    for (const [device, width, height] of [["desktop", 1440, 900], ["mobile", 390, 844]] as const) {
      await page.setViewportSize({ width, height });
      await expect(input).toBeInViewport();
      await expect(page.getByText("Follow-up reply 2", { exact: true })).toBeInViewport();
      await testInfo.attach(device + "-long-chat", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    }
    const top = page.getByText("Original question", { exact: true });
    await page.locator(".occ4-thread").evaluate(thread => new Promise<void>(resolve => {
      thread.addEventListener("scroll", () => resolve(), { once: true });
      thread.scrollTop = 0;
    }));
    await expect(top).toBeInViewport();
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(top).toBeInViewport();
    await expect(page.getByText("Follow-up reply 2", { exact: true })).not.toBeInViewport();
  });

  test("slow autosave keeps the composer usable and saves later turns to the original chat", async ({ page, db, e2eUser }, testInfo) => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let saves = 0;
    let replies = 0;
    await page.route("**/api/occ/chat", route => route.fulfill({ json: { intent: null, reply: "Reply " + ++replies } }));
    await page.route("**/api/occ/conversations", async route => {
      if (route.request().method() === "POST" && ++saves === 1) await gate;
      await route.continue();
    });
    await openCopilot(page);
    const box = page.getByRole("textbox", { name: "Message the Career Copilot" });
    const newChat = page.getByRole("button", { name: "New chat", exact: true });
    const status = page.getByText(/^(Saving…|Saved automatically|Chats save automatically)$/);
    try {
      await box.fill("What should I focus on?");
      await box.press("Enter");
      await expect(page.getByText("Reply 1", { exact: true })).toBeVisible();
      await box.fill("Could you explain further?");
      await expect.poll(() => saves).toBe(1);
      await expect(box).toBeFocused();
      await expect(box).toHaveValue("Could you explain further?");
      await expect(newChat).toBeEnabled();
      await expect(status).toHaveCount(0);
      await testInfo.attach("background-save", { body: await page.screenshot(), contentType: "image/png" });
      await box.press("Enter");
      await expect(page.getByText("Reply 2", { exact: true })).toBeVisible();
      await newChat.click();
      await box.fill("Unsent draft in a new chat");
      expect(saves).toBe(1);
    } finally { release(); }

    await expect.poll(() => db.occConversation.findMany({
      where: { userId: e2eUser.id }, select: { messages: { orderBy: { sequence: "asc" }, select: { text: true } } },
    }), { timeout: 10_000 }).toEqual([{ messages: [
      { text: "What should I focus on?" }, { text: "Reply 1" },
      { text: "Could you explain further?" }, { text: "Reply 2" },
    ] }]);
    expect(saves).toBe(2);
    await expect(box).toBeFocused();
    await expect(box).toHaveValue("Unsent draft in a new chat");
    await expect(status).toHaveCount(0);
    await expect(page.getByText("Reply 2", { exact: true })).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Conversations", exact: true }).click();
    await expect(newChat).toBeVisible();
    await expect(status).toHaveCount(0);
    await testInfo.attach("background-save-mobile", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
  });

  test("temporary attachments stay out of autosave and recovery does not repeat a paid action", async ({ page, db, e2eUser }, testInfo) => {
    const calls: Array<{ history: unknown[]; description?: string; cv?: string }> = [];
    await page.route("**/api/occ/chat", async route => {
      calls.push(route.request().postDataJSON());
      await route.fulfill({ json: { intent: null, reply: "Response " + calls.length } });
    });
    const cv = "Jane Example\nWork Experience\nSoftware Engineer at Private Employer\nSkills: Java and SQL";
    const job = "We are hiring a backend engineer. Responsibilities include private database development.";
    const input = page.getByRole("textbox", { name: "Message the Career Copilot" });
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await openCopilot(page);
    await openContext(page);
    await page.getByPlaceholder("…or paste your CV text").fill(cv);
    await button("Done").click();
    await openJob(page);
    await page.getByPlaceholder("…or paste the role's job description").fill(job);
    await page.getByLabel("Save this job description with the chat").uncheck();
    await testInfo.attach("job-privacy", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await button("Done").click();
    const question = "What should I focus on this week?";
    await input.fill(question);
    await input.dispatchEvent("keydown", { key: "Enter", repeat: true });
    await expect(input).toHaveValue(question);
    await input.press("Enter");
    await expect(page.getByText("Response 1", { exact: true })).toBeVisible();
    expect(calls[0]).toMatchObject({ cv, description: job });
    await button("Agent: Auto").click();
    const save = nextSave(page);
    await page.getByRole("menuitemradio", { name: /^Refine/ }).click();
    const payload = (await save).request().postDataJSON();
    expect(payload.context).toEqual({ cvDocumentId: null, jobDescription: null });
    expect(JSON.stringify(payload)).not.toContain("Private Employer");
    expect(JSON.stringify(payload)).not.toContain("private database");
    await expect.poll(() => db.occConversation.findFirst({ where: { userId: e2eUser.id } })).toMatchObject({
      composerMode: "refine", draftMissing: true, temporaryJob: true, cvDocumentId: null, jobDescription: null,
    });
    await page.reload();
    await page.getByRole("button", { name: /^What should I focus on this week\?/ }).click();
    await expect(button("Agent: Refine")).toBeVisible();
    await expect(button("Save chat")).toHaveCount(0);
    await expect(page.getByText(/Your unsaved CV was temporary/)).toContainText("job description was temporary");
    await expect(page.locator(".occ4-document")).toHaveCount(0);
    expect(calls).toHaveLength(1);
    for (const [device, width, height] of [["desktop", 1440, 900], ["mobile", 390, 844]] as const) {
      await page.setViewportSize({ width, height });
      await expect(input).toBeInViewport();
      await testInfo.attach(device + "-recovery", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    }
    await button("Agent: Refine").click();
    await page.getByRole("menuitemradio", { name: /^Auto/ }).click();
    await input.fill("What should I prioritise now?");
    await input.press("Enter");
    await expect(page.getByText("Response 2", { exact: true })).toBeVisible();
    expect(calls).toHaveLength(2);
    expect(calls[1].history).toEqual([]);
    expect(calls[1].cv).toBeUndefined();
    expect(calls[1].description).toBeUndefined();
  });

  test("retrying a failed restore reads history once and honours the last document boundary", async ({ page, db, e2eUser }) => {
    const chat = await db.occConversation.create({ data: {
      userId: e2eUser.id, title: "Resume fixture", composerMode: "auto", historyStart: 1,
      messages: { create: [
        { sequence: 0, sender: "you", text: "Earlier document" },
        { sequence: 1, sender: "OCC", text: "Current response" },
      ] },
    } });
    await page.route("**/api/occ/conversations/" + chat.id, route => route.fulfill({ status: 503, json: {} }), { times: 1 });
    const requests: unknown[] = [];
    await page.route("**/api/occ/chat", async route => {
      requests.push(route.request().postDataJSON().history);
      await route.fulfill({ json: { intent: null, reply: "Fresh reply" } });
    });
    await openCopilot(page);
    await page.getByRole("button", { name: /^Resume fixture/ }).click();
    const input = page.getByRole("textbox", { name: "Message the Career Copilot" });
    await expect(input).toBeDisabled();
    await page.getByRole("button", { name: "Retry loading chat" }).click();
    await expect(page.getByText("Current response", { exact: true })).toHaveCount(1);
    await expect(input).toBeEnabled();
    expect(requests).toHaveLength(0);
    await input.fill("What should I do next?");
    await input.press("Enter");
    await expect(page.getByText("Fresh reply")).toBeVisible();
    expect(requests).toEqual([[{ role: "OCC", text: "Current response" }]]);
  });

  test("a saved CV reopens with its job, but a later draft never reopens as the older version", async ({ page, db, e2eUser }) => {
    // Another CV is active, so the one saved here stays a separate copy with its own unsaved draft.
    const active = await save(db, e2eUser.id, "Active CV", "Acme Payments");
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: active.id } });
    await openCopilot(page);
    const input = page.getByRole("textbox", { name: "Message the Career Copilot" });
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const job = "We are hiring a backend engineer. Responsibilities include Java services and database development.";
    await openContext(page);
    await page.getByPlaceholder("…or paste your CV text").fill("Jane Example\nSoftware Engineer\nSummary\nDeveloped Java payment services for clients.\nWork Experience\nSoftware Engineer at Example Ltd\nSkills: Java and SQL");
    await button("Done").click();
    await openJob(page);
    await page.getByPlaceholder("…or paste the role's job description").fill(job);
    await button("Done").click();
    await input.fill("Save as a new version");
    await input.press("Enter");
    await expect(page.locator(".or-rcard__head").filter({ hasText: "Saved to your library" })).toBeVisible();
    const read = () => db.occConversation.findFirst({ where: { userId: e2eUser.id } });
    await expect.poll(read).toMatchObject({ cvDocumentId: expect.any(String), jobDescription: job, draftMissing: false });
    const chat = page.getByRole("button", { name: /^Save as a new version/ }).first();
    await page.reload();
    await chat.click();
    await expect(button("Preview CV")).toBeVisible();
    await expect(button("Preview job description")).toBeVisible();
    await page.locator(".occ4-head .occ4-pv-toggle").click();
    await button("Edit").click();
    const field = page.getByRole("textbox", { name: "Professional summary", exact: true });
    await field.fill("Developed Java services and Kafka workflows for clients.");
    await field.blur();
    await expect.poll(read).toMatchObject({ cvDocumentId: null, draftMissing: true });
    await page.reload();
    await chat.click();
    await expect(page.getByText(/Your unsaved CV was temporary/)).toBeVisible();
    await expect(button("Preview CV")).toHaveCount(0);
    await expect(button("Preview job description")).toBeVisible();
    expect(await db.document.count({ where: { userId: e2eUser.id } })).toBe(2);
  });

  test("unsent messages and unconfirmed attachments stay with their chat in memory", async ({ page, db, e2eUser }, testInfo) => {
    let calls = 0;
    await page.route("**/api/occ/chat", async route => {
      calls++;
      await route.fulfill({ json: { intent: null, reply: "Reply to the sent message" } });
    });
    await openCopilot(page);
    const input = page.getByRole("textbox", { name: "Message the Career Copilot" });
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const first = "Private thought about my next role";
    const second = "What should I ask the hiring manager?";
    const job = "We are hiring a software engineer for a private project.";
    await input.fill(first);
    await openJob(page);
    const editor = page.getByPlaceholder("…or paste the role's job description");
    await editor.fill(job);
    await button("New chat").click();
    await expect(input).toHaveValue("");
    await expect(editor).toHaveCount(0);
    await expect(button("Draft 1")).toHaveText("Draft 1");
    await input.fill(second);
    await button("Draft 1").click();
    await expect(input).toHaveValue(first);
    await expect(editor).toHaveValue(job);
    await expect(page.locator(".occ4-document")).toHaveCount(0);
    await testInfo.attach("chat-draft", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await button("Cancel").click();
    await button("Draft 2").click();
    await expect(input).toHaveValue(second);
    expect(calls).toBe(0);
    expect(await db.occConversation.count({ where: { userId: e2eUser.id } })).toBe(0);
    const saved = nextSave(page);
    await input.press("Enter");
    await expect(button(second)).toBeVisible();
    const payload = (await saved).request().postDataJSON();
    expect(payload.title).toBe(second);
    expect(JSON.stringify(payload)).not.toContain(first);
    expect(JSON.stringify(payload)).not.toContain(job);
    expect(calls).toBe(1);
    await page.reload();
    await expect(button(second)).toBeVisible();
    await expect(button("Draft 1")).toHaveCount(0);
    await expect(input).toHaveValue("");
  });

  test("older chats remain searchable across tied timestamps, a deleted page boundary and a retry", async ({ page, db, e2eUser }, testInfo) => {
    const updatedAt = new Date("2026-01-10T10:00:00.000Z");
    const prefix = e2eUser.id;
    await db.occConversation.createMany({ data: Array.from({ length: 52 }, (_, i) => ({
      userId: e2eUser.id, id: prefix + String(i).padStart(3, "0"), updatedAt,
      title: i < 2 ? "Archived interview " + i : "Career plan " + i,
    })) });
    const bad = await page.request.get("/api/occ/conversations?cursor=invalid");
    expect(bad.status()).toBe(400);
    await openCopilot(page);
    const titles = page.getByRole("button", { name: /^Career plan / });
    await expect(titles).toHaveCount(50);
    const search = page.getByRole("searchbox", { name: "Search chats" });
    await search.fill("archived");
    await expect(page.getByText("No matches in loaded chats")).toBeVisible();
    await db.occConversation.delete({ where: { id: prefix + "002" } });
    await page.route("**/api/occ/conversations?cursor=*", route => route.fulfill({ status: 503, json: {} }), { times: 1 });
    const more = page.getByRole("button", { name: "Load older chats" });
    await more.click();
    await page.getByRole("button", { name: "Retry loading chats" }).click();
    await expect(page.getByRole("button", { name: /^Archived interview / })).toHaveCount(2);
    await expect(search).toHaveValue("archived");
    await expect(more).toHaveCount(0);
    await testInfo.attach("chat-history-desktop", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Conversations", exact: true }).click();
    const older = page.getByRole("button", { name: "Archived interview 0", exact: true });
    await expect(older).toBeInViewport();
    await testInfo.attach("chat-history-mobile", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await older.click();
    await expect(page.getByText(/No AI request was repeated/)).toBeVisible();
  });

  test("a Career chat autosaves, reopens after reload and can be deleted", async ({ page, db, e2eUser }) => {
    await page.route("**/api/occ/chat", (route) => route.fulfill({ json: { intent: null, reply: "Here is a short answer." } }));
    await openCopilot(page);
    await page.getByRole("textbox", { name: "Message the Career Copilot" }).fill("What should I focus on this week?");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.getByText("Here is a short answer.")).toBeVisible();
    await expect.poll(() => db.occConversation.count({ where: { userId: e2eUser.id } })).toBe(1);

    const saved = await db.occConversation.findMany({ where: { userId: e2eUser.id }, include: { messages: true } });
    expect(saved).toHaveLength(1);
    expect(saved[0].messages.map((m) => m.text)).toContain("Here is a short answer.");

    await page.reload();
    await page.getByRole("button", { name: /^What should I focus on this week\?/ }).click();
    await expect(page.getByText("Here is a short answer.")).toBeVisible();
    await page.getByRole("button", { name: /^Delete What should I focus on this week\?/ }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect.poll(() => db.occConversation.count({ where: { id: saved[0].id } })).toBe(0);
    await expect(page.getByText("Here is a short answer.")).toHaveCount(0);
  });
});

test.describe("v4 Interview page", () => {
  test.skip(process.env.ORIRE_OCC_ENABLED !== "true" || process.env.ORIRE_V4_ROLLOUT_MODE !== "public", "Run with ORIRE_OCC_ENABLED=true");
  const jd = "We are hiring a secondary teacher. Responsibilities include curriculum development, lesson planning, and helping students with mathematics.";

  test("practice preserves the question and answer after a feedback failure", async ({ page, db, e2eUser }) => {
    await db.user.update({ where: { id: e2eUser.id }, data: { emailVerified: new Date() } });
    await db.entitlement.create({ data: { userId: e2eUser.id, plan: "career" } });
    await signIn(page);
    const answer = "I teach new topics with a worked example, then students practise in pairs.";
    const question = "Tell me about teaching a hard topic.";
    const feedbackRequests: unknown[] = [];
    await page.route("**/api/occ/interview", async (route) => {
      const data = route.request().postDataJSON();
      if (data.mode === "question") {
        await route.fulfill({ json: { question: { question, focus: "Teaching approach", answerStarters: ["Start with a real example.", "Describe what you did."] } } });
      } else {
        feedbackRequests.push(data);
        if (feedbackRequests.length === 1) {
          await route.fulfill({ status: 503, json: { error: "Feedback temporarily unavailable." } });
          return;
        }
        await route.fulfill({ json: { feedback: { strength: "You gave a classroom example.", improvement: "Say what changed for the students.", example: null, followUp: "How did you check understanding?", betterWording: null, whyBetter: null } } });
      }
    });
    await page.goto("/app/studio/interview");
    const consent = page.getByRole("dialog", { name: "Cookie consent" });
    await consent.getByRole("button", { name: "Decline", exact: true }).click();
    await expect(consent).not.toBeVisible();
    await page.getByPlaceholder("Paste the full job posting here.").fill(jd);
    await page.getByRole("button", { name: "Start the interview" }).click();
    const currentQuestion = page.getByRole("heading", { name: question });
    await expect(currentQuestion).toBeVisible();
    const send = page.getByRole("button", { name: "Get feedback" });
    await expect(send).toBeDisabled();
    const answerBox = page.getByPlaceholder("Write your answer here.");
    await answerBox.fill(answer);
    await send.click();
    const error = page.getByRole("alert").filter({ hasText: "Feedback temporarily unavailable." });
    await expect(error).toBeVisible();
    await expect(currentQuestion).toBeVisible();
    await expect(answerBox).toHaveValue(answer);
    await send.click();
    await expect(error).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Feedback" })).toBeVisible();
    await expect(page.getByText("You gave a classroom example.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Next question" })).toBeVisible();
    expect(feedbackRequests).toHaveLength(2);
    expect(feedbackRequests[0]).toMatchObject({ mode: "feedback", description: jd, question, answer, turnIndex: 0 });
    expect(feedbackRequests[1]).toEqual(feedbackRequests[0]);
  });
});

const interpret = process.env.NEXT_PUBLIC_ORIRE_INTENT_INTERPRETER === "true";
const composer = (page: Page) => page.getByRole("textbox", { name: "Message the Career Copilot" });
const thread = (page: Page) => page.getByRole("log", { name: "Conversation messages" });
const picker = (page: Page) => page.getByRole("group", { name: "Choose a CV" });
const suggested = (page: Page) => page.getByRole("button", { name: /^Add active CV/ });
const attached = (page: Page) => page.getByRole("button", { name: "Preview CV", exact: true });

const cvFor = (company: string) => {
  const cv = structuredClone(sampleCV);
  cv.experience[0] = { ...cv.experience[0], company };
  return cv;
};
const save = (db: PrismaClient, userId: string, title: string, company: string) =>
  db.document.create({ data: { userId, title, template: "aurora", data: JSON.parse(JSON.stringify(cvFor(company))) } });

async function openAt(page: Page, path = "/app/copilot") {
  await page.goto(path);
  const consent = page.getByRole("dialog", { name: "Cookie consent" });
  await consent.getByRole("button", { name: "Decline", exact: true }).click();
  await expect(consent).toBeHidden();
}

/** The section comparison is the only AI call these requests may make. */
async function stubChoice(page: Page) {
  const requests: { instruction: string; groups: { role: string; current: string[]; offered: string[] }[] }[] = [];
  await page.route("**/api/occ/{advise,chat}", route => route.fulfill({ status: 500, json: { error: "Unexpected AI request" } }));
  await page.route("**/api/ai/refine", async route => {
    const { section } = route.request().postDataJSON();
    requests.push(section);
    await route.fulfill({ json: { ok: true, raw: JSON.stringify({ groups: section.groups.map((g: { current: string[] }) => ({ keep: ["n2", "n1", ...(g.current.length ? ["c1"] : [])], reason: "These show measured results." })) }) } });
  });
  return requests;
}

test.describe("v4 Copilot CV choice", () => {
  test.skip(process.env.ORIRE_OCC_ENABLED !== "true" || process.env.ORIRE_V4_ROLLOUT_MODE !== "public", "Run with ORIRE_OCC_ENABLED=true");

  test.beforeEach(async ({ page, db, e2eUser }) => {
    await db.user.update({ where: { id: e2eUser.id }, data: { emailVerified: new Date() } });
    await db.entitlement.create({ data: { userId: e2eUser.id, plan: "career" } });
    await signIn(page);
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test("a request with pasted bullets asks which CV to use, and the chosen CV becomes active in Studio", async ({ page, db, e2eUser }, testInfo) => {
    const active = await save(db, e2eUser.id, "General CV", "Acme Payments");
    const other = await save(db, e2eUser.id, "Northwind CV", "Northwind");
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: active.id } });
    const requests = await stubChoice(page);
    await openAt(page);
    await expect(suggested(page)).toBeVisible();
    await composer(page).fill(BULLET_COMPARISON);
    await composer(page).press("Enter");
    await expect(page.getByRole("group", { name: "How should I use this text?" })).toHaveCount(0);
    await expect(thread(page)).toContainText("Which CV should I use");
    await expect(picker(page).getByRole("button", { name: /General CV/ })).toBeVisible();
    const choice = picker(page).getByRole("button", { name: /Northwind CV/ });
    await expect(choice).toBeVisible();
    expect(requests).toHaveLength(0);
    await testInfo.attach("cv-choice-desktop", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(choice).toBeInViewport();
    await expect(composer(page)).toBeInViewport();
    await testInfo.attach("cv-choice-mobile", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await choice.click();
    await expect(thread(page)).toContainText("Section rewrite");
    expect(requests).toHaveLength(1);
    expect(requests[0].groups).toHaveLength(1);
    expect(requests[0].groups[0].role).toContain("Northwind");
    expect(requests[0].groups[0].offered).toHaveLength(13);
    await expect(picker(page)).toHaveCount(0);
    await expect(attached(page)).toHaveText("Northwind CV");
    await expect.poll(async () => (await db.user.findUniqueOrThrow({ where: { id: e2eUser.id } })).activeDocumentId).toBe(other.id);
    expect((await db.document.findUniqueOrThrow({ where: { id: active.id } })).data).toEqual(cvFor("Acme Payments"));
    // The saved chat keeps the whole request.
    await expect.poll(async () => (await db.occMessage.findFirst({ where: { conversation: { userId: e2eUser.id }, sender: "you" } }))?.text)
      .toBe(BULLET_COMPARISON);
    await page.goto("/app/studio");
    await expect(page.getByRole("region", { name: "CV preview", exact: true })).toContainText("Northwind");
  });

  test("the active CV waits greyed in the message box until it is clicked", async ({ page, db, e2eUser }, testInfo) => {
    const active = await save(db, e2eUser.id, "Northwind CV", "Northwind");
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: active.id } });
    const requests = await stubChoice(page);
    await openAt(page, "/app/studio");
    await expect(page.getByRole("region", { name: "CV preview", exact: true })).toContainText("Northwind");
    await page.getByRole("button", { name: "Copilot", exact: true }).click();
    await expect(suggested(page)).toContainText("Northwind CV");
    await expect(attached(page)).toHaveCount(0);
    await testInfo.attach("suggested-cv-docked", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await suggested(page).click();
    await expect(attached(page)).toHaveText("Northwind CV");
    await expect(suggested(page)).toHaveCount(0);
    await testInfo.attach("attached-cv-docked", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.getByRole("button", { name: "Remove CV", exact: true }).click();
    await expect(suggested(page)).toBeVisible();
    await suggested(page).click();
    await composer(page).fill(BULLET_COMPARISON);
    await composer(page).press("Enter");
    await expect(thread(page)).toContainText("Section rewrite");
    await expect(thread(page)).not.toContainText("Which CV should I use");
    expect(requests).toHaveLength(1);
    expect(requests[0].groups[0].role).toContain("Northwind");
  });

  test("a new account is asked to add a CV and keeps the request", async ({ page }) => {
    const requests = await stubChoice(page);
    await openAt(page);
    await expect(suggested(page)).toHaveCount(0);
    await composer(page).fill(BULLET_COMPARISON);
    await composer(page).press("Enter");
    await page.getByRole("button", { name: "Add CV", exact: true }).click();
    await page.getByRole("textbox", { name: "CV text" }).fill("Jane Example\nWork Experience\nSoftware Engineer at Northwind\nSkills: Java and SQL");
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await expect(thread(page)).toContainText("Section rewrite");
    expect(requests.map(r => r.groups[0].offered.length)).toEqual([13]);
  });

  test("choosing another CV never discards an unsaved chat CV without a second confirmation", async ({ page, db, e2eUser }) => {
    test.skip(interpret, "The picker flow is identical; the interpreter does not ask again for an attached CV");
    await save(db, e2eUser.id, "Northwind CV", "Northwind");
    await openAt(page);
    await page.getByRole("button", { name: "Tools and attachments" }).click();
    await page.getByRole("menuitem", { name: "Upload CV" }).click();
    await page.getByRole("textbox", { name: "CV text" }).fill("Jane Example\nWork Experience\nSoftware Engineer at Example Ltd\nSkills: Java and SQL");
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await page.getByRole("button", { name: "Tools and attachments" }).click();
    await page.getByRole("menuitem", { name: "Choose from library" }).click();
    await page.locator(".occ4-lib-row").getByRole("button", { name: "Open", exact: true }).click();
    await expect(page.getByText("Replace the Copilot draft?", { exact: true })).toBeVisible();
    await expect(page.locator("#copilot-cv-paper")).toContainText("Jane Example");
  });

  test("one request rewrites every role it covers, one skippable change each, only after approval", async ({ page, db, e2eUser }, testInfo) => {
    const cv = structuredClone(sampleCV);
    cv.experience = [
      { id: "s1", company: "Northwind", role: "Staff Software Engineer", highlights: ["Led API design reviews."] },
      { id: "s2", company: "Northwind", role: "Senior Software Engineer", highlights: ["Built payment services."] },
      { id: "s3", company: "Northwind", role: "Senior Java Software Engineer", highlights: ["Tuned Java services."] },
    ];
    const doc = await db.document.create({ data: { userId: e2eUser.id, title: "Northwind CV", template: "aurora", data: JSON.parse(JSON.stringify(cv)) } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    const read = async () => (await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data;
    const requests = await stubChoice(page);
    await openAt(page);
    await suggested(page).click();
    await composer(page).fill(BULLET_COMPARISON);
    await composer(page).press("Enter");
    await expect(thread(page)).toContainText("Section rewrite");
    await expect(page.getByRole("button", { name: "Apply 3 changes", exact: true })).toBeVisible();
    expect(requests).toHaveLength(1);
    expect(requests[0].groups.map(g => g.offered.length)).toEqual([5, 4, 4]);
    await expect(thread(page)).toContainText("Keeps 1 from your CV and 2 of your 5 new bullets.");
    await page.locator(".or-diff__new").first().scrollIntoViewIfNeeded();
    await testInfo.attach("section-rewrite-desktop", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator(".or-diff__new").first().scrollIntoViewIfNeeded();
    await testInfo.attach("section-rewrite-mobile", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("button", { name: "Accepted", exact: true }).nth(1).click();
    await page.getByRole("button", { name: "Apply 2 changes", exact: true }).click();
    expect(await read()).toEqual(cv);
    await page.getByRole("button", { name: "Approve and update Studio" }).click();
    const offered = requests[0].groups.map(g => g.offered);
    const expected = structuredClone(cv);
    expected.experience[0].highlights = [offered[0][1], offered[0][0], "Led API design reviews."];
    expected.experience[2].highlights = [offered[2][1], offered[2][0], "Tuned Java services."];
    await expect.poll(read).toEqual(expected);
  });

  test("“Do that” rewrites the summary under discussion, not the bullets refined earlier", async ({ page, db, e2eUser }, testInfo) => {
    const cv = structuredClone(sampleCV);
    cv.basics.summary = "Backend engineer working with Kotlin, Java and Spring Boot.";
    cv.experience = [{ id: "f1", company: "Northwind", role: "Senior Software Engineer", highlights: ["Led API design reviews."] }];
    const doc = await db.document.create({ data: { userId: e2eUser.id, title: "Northwind CV", template: "aurora", data: JSON.parse(JSON.stringify(cv)) } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    const read = async () => (await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data;
    const advice = "It is solid for a senior profile. For Staff, I'd emphasize architecture influence. If you want, I can help rewrite it to sound more Staff-level.";
    const chats: string[] = [];
    await page.route("**/api/occ/chat", async route => {
      chats.push(route.request().postDataJSON().message);
      await route.fulfill({ json: !interpret ? { reply: advice } : chats.at(-1) === "Do that"
        ? { kind: "accept", transition: "continue" } : { kind: "answer", transition: "start", text: advice } });
    });
    const summary = "Backend engineer who guides API design across Kotlin, Java and Spring Boot services.";
    let wording = summary;
    const refines: { section?: { groups: unknown[] }; guidance?: { instruction: string } }[] = [];
    await page.route("**/api/ai/refine", async route => {
      const body = route.request().postDataJSON();
      refines.push(body);
      // The model oversteps on purpose: it also rewrites the bullets.
      await route.fulfill({ json: { ok: true, raw: JSON.stringify(body.section
        ? { groups: body.section.groups.map(() => ({ keep: ["n1", "c1"], reason: "Clear results." })) }
        : { summary: wording, experience: [{ ref: 0, highlights: ["Rewrote the bullets again."] }] }) } });
    });
    await openAt(page);
    await suggested(page).click();
    await composer(page).fill(BULLET_COMPARISON);
    await composer(page).press("Enter");
    await expect(thread(page)).toContainText("Section rewrite");
    await composer(page).fill("What do you think about the summary for a Staff Backend Engineer?");
    await composer(page).press("Enter");
    await expect(thread(page)).toContainText("more Staff-level");
    const go = async () => {
      // The interpreter shows the scope and cost with the advice, so accepting it runs exactly that.
      if (interpret) await expect(page.getByRole("button", { name: "Rewrite your summary · 1 refine", exact: true })).toBeVisible();
      await composer(page).fill("Do that");
      await composer(page).press("Enter");
    };
    await go();
    await expect(thread(page)).toContainText("Rewriting only your summary.");
    await expect(thread(page)).toContainText("Refine — suggested edits");
    await expect(page.locator(".or-diff__new").last()).toHaveText(summary);
    await expect(thread(page)).not.toContainText("Rewrote the bullets again.");
    expect(chats).toHaveLength(interpret ? 2 : 1);
    expect(refines).toHaveLength(2);
    expect(refines[1].guidance?.instruction).toContain("Rewrite only your summary.");
    expect(refines[1].guidance?.instruction).not.toContain("bulletins");
    await testInfo.attach("follow-up-summary-only", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    expect(await read()).toEqual(cv);
    await page.getByRole("button", { name: "Apply 1 change", exact: true }).last().click();
    await page.getByRole("button", { name: "Approve and update Studio" }).click();
    await expect.poll(read).toEqual({ ...cv, basics: { ...cv.basics, summary } });

    // A figure the CV never mentions is discarded, not offered for review.
    wording = "Backend engineer who guides 4500 engineers.";
    await composer(page).fill("Is the summary strong enough now?");
    await composer(page).press("Enter");
    await expect.poll(() => chats.length).toBe(interpret ? 3 : 2);
    await expect(thread(page).getByText(advice)).toHaveCount(2);
    await go();
    await expect(thread(page)).toContainText("added a figure that isn't in your CV (4500)");
    await expect.poll(read).toEqual({ ...cv, basics: { ...cv.basics, summary } });
  });

  test("an unclear follow-up opens a pop-up, and one tap continues the request", async ({ page, db, e2eUser }, testInfo) => {
    test.skip(interpret, "The interpreter offers the parts as buttons with the advice, covered below");
    const cv = cvFor("Northwind");
    cv.basics.summary = "Backend engineer working with Kotlin and Java.";
    const doc = await db.document.create({ data: { userId: e2eUser.id, title: "Northwind CV", template: "aurora", data: JSON.parse(JSON.stringify(cv)) } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    const advice = "Both are clear. If you want, I can tighten them.";
    let chats = 0;
    await page.route("**/api/occ/chat", route => { chats++; return route.fulfill({ json: interpret ? { kind: "answer", transition: "start", text: advice } : { reply: advice } }); });
    const instructions: string[] = [];
    await page.route("**/api/ai/refine", route => {
      instructions.push(route.request().postDataJSON().guidance.instruction);
      return route.fulfill({ json: { ok: true, raw: JSON.stringify({ summary: "Backend engineer in Kotlin and Java." }) } });
    });
    await openAt(page);
    await suggested(page).click();
    await composer(page).fill("What do you think about my summary and skills?");
    await composer(page).press("Enter");
    await expect(thread(page)).toContainText(advice);
    await composer(page).fill("Do that");
    await composer(page).press("Enter");
    const popup = page.getByRole("dialog", { name: /Which part of your CV should I rewrite/ });
    await expect(popup.getByRole("button", { name: "Your summary" })).toBeVisible();
    await expect(popup.getByRole("button", { name: "Your skills" })).toBeVisible();
    await expect(popup).toContainText("Uses 1 monthly refine.");
    expect(instructions).toHaveLength(0);
    await testInfo.attach("clarify-desktop", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(popup.getByRole("button", { name: "Something else…" })).toBeInViewport();
    await expect(composer(page)).toBeInViewport();
    await testInfo.attach("clarify-mobile", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await popup.getByRole("button", { name: "Your summary" }).click();
    await expect(popup).toHaveCount(0);
    await expect(page.locator(".or-diff__new").last()).toHaveText("Backend engineer in Kotlin and Java.");
    expect(instructions).toHaveLength(1);
    expect(instructions[0]).toContain("Rewrite only your summary.");
    expect(chats).toBe(1);
    expect((await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data).toEqual(cv);
  });

  test("a pasted heading that matches no role is placed with one tap", async ({ page, db, e2eUser }) => {
    const cv = structuredClone(sampleCV);
    cv.experience = [
      { id: "s1", company: "Northwind", role: "Staff Software Engineer", highlights: ["Led API design reviews."] },
      { id: "s2", company: "Northwind", role: "Senior Software Engineer", highlights: ["Built booking services."] },
    ];
    const doc = await db.document.create({ data: { userId: e2eUser.id, title: "Northwind CV", template: "aurora", data: JSON.parse(JSON.stringify(cv)) } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    const requests = await stubChoice(page);
    await openAt(page);
    await suggested(page).click();
    await composer(page).fill(BULLET_COMPARISON);
    await composer(page).press("Enter");
    const popup = page.getByRole("dialog", { name: /Senior Java Software Engineer/ });
    await popup.getByRole("button", { name: "Senior Software Engineer, Northwind" }).click();
    await expect(thread(page)).toContainText("Section rewrite");
    expect(requests).toHaveLength(1);
    expect(requests[0].groups.map(g => g.offered.length)).toEqual([5, 8]);
    // Closing a pop-up changes nothing and leaves the message box usable.
    await composer(page).fill(BULLET_COMPARISON);
    await composer(page).press("Enter");
    await popup.getByRole("button", { name: "Close choices" }).click();
    await expect(popup).toHaveCount(0);
    await expect(composer(page)).toBeFocused();
    expect(requests).toHaveLength(1);
  });

  test("interpreted choices continue the task, and suggestions on screen can be picked in plain words", async ({ page, db, e2eUser }) => {
    test.skip(!interpret, "Requires the interpreter build");
    const cv = cvFor("Northwind");
    cv.basics.summary = "Backend engineer working with Kotlin and Java.";
    const doc = await db.document.create({ data: { userId: e2eUser.id, title: "Northwind CV", template: "aurora", data: JSON.parse(JSON.stringify(cv)) } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    const calls: { message: string; task?: string; state?: string }[] = [];
    await page.route("**/api/occ/chat", route => {
      calls.push(route.request().postDataJSON());
      return route.fulfill({ json: calls.length === 1
        ? { kind: "clarify", transition: "start", text: "Do you want a shorter summary or a new headline?", options: ["A shorter summary", "A new headline"] }
        : calls.length === 2 ? { kind: "edit", transition: "continue", operations: [{ section: "basics", action: "rewrite", field: "summary" }] }
        : calls.length === 3 ? { kind: "tool", transition: "start", tool: "refine" }
        : { kind: "select", transition: "continue", picks: [1] } });
    });
    await page.route("**/api/ai/refine", route => route.fulfill({ json: { ok: true, raw: JSON.stringify({ summary: "Backend engineer in Kotlin and Java." }) } }));
    await openAt(page);
    await suggested(page).click();
    await composer(page).fill("Tidy the top of it");
    await composer(page).press("Enter");
    await page.getByRole("dialog", { name: /shorter summary or a new headline/ }).getByRole("button", { name: "A shorter summary" }).click();
    await expect(page.getByRole("button", { name: "Prepare edits · 1 refine" })).toBeVisible();
    expect(calls[1].message).toBe("A shorter summary");
    expect(JSON.parse(calls[1].task!)).toMatchObject({ turns: ["Tidy the top of it"], question: "Do you want a shorter summary or a new headline?" });
    await page.getByRole("button", { name: "Dismiss", exact: true }).click();
    await composer(page).fill("Now do the whole document");
    await composer(page).press("Enter");
    await page.getByRole("button", { name: "Refine my CV · 1 refine" }).click();
    await expect(thread(page)).toContainText("Refine — suggested edits");
    await composer(page).fill("The summary one is good");
    await composer(page).press("Enter");
    const approval = page.getByRole("region", { name: "Confirm CV changes" });
    await expect(approval).toContainText("Backend engineer in Kotlin and Java.");
    expect(JSON.parse(calls[3].state!).suggestions.items[0]).toMatchObject({ n: 1, wording: "Backend engineer in Kotlin and Java." });
    expect((await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data).toEqual(cv);
  });

  test("Compare keeps showing an approved change, and says whether it is saved", async ({ page, db, e2eUser }, testInfo) => {
    const doc = await save(db, e2eUser.id, "Northwind CV", "Northwind");
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    await stubChoice(page);
    const stored = async () => JSON.stringify((await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data);
    const compare = async () => { await composer(page).fill("Compare changes"); await composer(page).press("Enter"); };
    const chip = async () => {
      await page.getByRole("button", { name: "▦ CV" }).click();
      await page.getByRole("button", { name: "Compare", exact: true }).click();
    };
    const panel = page.getByRole("complementary", { name: "Working CV preview" });
    const shown = panel.getByRole("region", { name: "Compare changes" });
    const card = page.locator(".or-rcard").filter({ has: page.locator(".occ4-version-diff") }).last();
    const shot = async (name: string) => testInfo.attach(name, { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await openAt(page, "/app/studio");
    await page.getByRole("button", { name: "Copilot", exact: true }).click();
    await page.getByRole("button", { name: "Expand Copilot" }).click();
    await suggested(page).click();
    await composer(page).fill(BULLET_COMPARISON);
    await composer(page).press("Enter");
    await page.getByRole("button", { name: /^Apply 1 change/ }).click();
    const approval = page.getByRole("region", { name: "Confirm CV changes" });
    await expect(approval).toBeVisible();
    const before = await stored();

    // Waiting for approval: the proposed change, and that it is not applied.
    await chip();
    await expect(shown).toContainText("Proposed changes");
    await expect(shown).toContainText("Not applied yet");
    await expect(shown.locator(".or-diff__new")).toContainText("latency by 41%");
    await expect(approval).toBeVisible();
    expect(await stored()).toBe(before);
    await shot("compare-pending");

    await approval.getByRole("button", { name: "Approve and update Studio" }).click();
    await expect(thread(page)).toContainText("Approved changes applied to your Studio CV.");
    expect(await stored()).toContain("latency by 41%");
    await chip();
    await expect(shown.getByText("These changes are saved in your Studio CV.")).toBeVisible();
    await expect(shown.locator(".or-diff__new")).toContainText("latency by 41%");
    await shot("compare-approved");
    await panel.getByRole("button", { name: "Close preview" }).click();

    // Another edit in Studio must not hide the first one.
    await page.getByRole("button", { name: "Close Copilot" }).click();
    await page.getByLabel("Live edit").click();
    const name = page.locator(".v4-paper-crop [contenteditable=true]").first();
    await name.fill("Ada Example");
    await name.blur();
    await expect.poll(stored).toContain("Ada Example");
    await page.getByRole("button", { name: "Copilot", exact: true }).click();
    await compare();
    await expect(card).toContainText("Ada Example");
    await expect(card).toContainText("latency by 41%");

    // A reload starts a new chat, so the last saved change comes from the CV's history.
    await page.reload();
    await page.getByRole("button", { name: "Copilot", exact: true }).click();
    await suggested(page).click();
    await compare();
    await expect(card).toContainText("Last saved change");
    await expect(card.locator(".or-diff__new")).toContainText("Ada Example");
    await expect(thread(page)).not.toContainText("same content");
    await shot("compare-after-reload");
  });

  test("a reload keeps the suggestions, the CV images and what was approved or declined", async ({ page, db, e2eUser }, testInfo) => {
    const doc = await save(db, e2eUser.id, "Northwind CV", "Northwind");
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    await stubChoice(page);
    const stored = async () => JSON.stringify((await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data);
    const records = async () => (await db.occMessage.findMany({ where: { conversation: { userId: e2eUser.id } }, orderBy: { sequence: "asc" } }))
      .flatMap(m => m.record ? [(m.record as { kind: string }).kind] : []);
    const card = (kind: string) => thread(page).locator(`[data-record="${kind}"]`);
    const shot = async (name: string) => testInfo.attach(name, { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await openAt(page);
    await suggested(page).click();
    await composer(page).fill(BULLET_COMPARISON);
    await composer(page).press("Enter");
    const apply = page.getByRole("button", { name: /^Apply 1 change/ });
    const approval = page.getByRole("region", { name: "Confirm CV changes" });
    await apply.click();
    const before = await stored();
    await approval.getByRole("button", { name: "Cancel" }).click();
    await expect(card("declined")).toContainText("Nothing was applied");
    expect(await stored()).toBe(before);
    await apply.click();
    await approval.getByRole("button", { name: "Approve and update Studio" }).click();
    await expect(card("approved").getByRole("button", { name: "Enlarge cv after" })).toBeVisible();
    await expect.poll(records).toEqual(["suggested", "declined", "approved"]);
    const after = await stored();
    expect(after).toContain("latency by 41%");

    await page.reload();
    await thread(page).waitFor();
    await page.getByRole("button", { name: /^I want|bullets/i }).first().click();
    await expect(card("suggested").locator(".or-diff__new")).toContainText("latency by 41%");
    await expect(card("declined")).toContainText("Nothing was applied");
    await expect(card("declined").locator(".or-diff__new")).toContainText("latency by 41%");
    await expect(card("approved")).toContainText("Saved in “Northwind CV”");
    await expect(thread(page)).toContainText("shown as a record");
    // Images are the CV as it was, not as it is now, and the record cannot change anything.
    await card("approved").getByRole("button", { name: "Enlarge cv before" }).click();
    await expect(card("approved").locator(".occ4-record-cv").first()).not.toContainText("latency by 41%");
    await expect(card("approved").locator(".occ4-record-cv").last()).toContainText("latency by 41%");
    await card("approved").getByRole("button", { name: "Shrink cv before" }).click();
    await expect(apply).toHaveCount(0);
    expect(await stored()).toBe(after);
    await card("declined").scrollIntoViewIfNeeded();
    await shot("saved-chat-declined");
    await card("approved").scrollIntoViewIfNeeded();
    await shot("saved-chat-approved");
    await page.setViewportSize({ width: 390, height: 844 });
    await card("approved").scrollIntoViewIfNeeded();
    await shot("saved-chat-mobile");
    await page.setViewportSize({ width: 1440, height: 900 });

    // Another account cannot read the images, and they go when the CV goes.
    const revision = await db.documentRevision.findFirstOrThrow({ where: { documentId: doc.id }, orderBy: { toUpdatedAt: "desc" } });
    const url = `/api/v4/cv-resources?id=${doc.id}&history=true&savedAt=${revision.toUpdatedAt.toISOString()}`;
    const read = () => page.request.get(url, { headers: { "X-Orire-Actor": e2eUser.id } });
    expect((await read()).status()).toBe(200);
    const other = await db.user.create({ data: { email: `record-${Date.now()}@example.test` } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: null } });
    await db.document.update({ where: { id: doc.id }, data: { userId: other.id } });
    expect((await read()).status()).toBe(404);
    await db.user.delete({ where: { id: other.id } });
    await page.reload();
    await page.getByRole("button", { name: /^I want|bullets/i }).first().click();
    await expect(card("approved")).toContainText("that CV was deleted");
    await card("approved").getByText("See the change").click();
    await expect(card("approved").locator(".or-diff__new")).toContainText("latency by 41%");
  });

  test("an offer to edit is remembered and taken up in any words, with no dead ends", async ({ page, db, e2eUser }, testInfo) => {
    test.skip(!interpret, "Requires the interpreter build");
    const cv = cvFor("Northwind");
    cv.basics.summary = "Backend engineer working with Kotlin and Java.";
    cv.skills = [{ id: "sk", category: "Languages", items: ["Kotlin", "Java"] }];
    const doc = await db.document.create({ data: { userId: e2eUser.id, title: "Northwind CV", template: "aurora", data: JSON.parse(JSON.stringify(cv)) } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    const calls: { message: string; state?: string; cv: string }[] = [];
    let reply: { status?: number; json: object };
    await page.route("**/api/occ/chat", route => { calls.push(route.request().postDataJSON()); return route.fulfill(reply); });
    const refines: { guidance: { instruction: string } }[] = [];
    await page.route("**/api/ai/refine", route => { refines.push(route.request().postDataJSON());
      return route.fulfill({ json: { ok: true, raw: JSON.stringify({ title: "Principal Engineer", summary: "Backend engineer delivering services in Kotlin and Java." }) } }); });
    const send = async (text: string) => { await composer(page).fill(text); await composer(page).press("Enter"); };
    const all = page.getByRole("button", { name: "Rewrite your summary, your skills and your experience · 1 refine" });
    await openAt(page);
    await suggested(page).click();

    // The wording from the report: an offer written as prose, with no offer attached.
    reply = { json: { kind: "answer", transition: "start", text: "Lead the summary with production ownership, surface one service in your experience, and reorder your skills. If you want, I can propose the highest-impact edits by CV section." } };
    await send("What can be done to improve this CV to match the JD?");
    await expect(all).toBeVisible();
    expect(calls[0].cv).toContain("Kotlin");
    await expect(page.getByRole("button", { name: "Only your summary" })).toBeVisible();
    await testInfo.attach("copy-offer", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await testInfo.attach("copy-offer-mobile", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 1440, height: 900 });

    // An unusable reply keeps the offer open instead of asking for an employer and a bullet.
    reply = { status: 502, json: { error: "unusable" } };
    await send("yes propose");
    await expect(thread(page)).toContainText("My suggestion is still open below");
    await expect(all).toBeVisible();
    expect(JSON.parse(calls[1].state!).offer).toEqual({ action: "rewrite your summary, your skills and your experience", parts: ["your summary", "your skills", "your experience"] });
    expect(refines).toHaveLength(0);

    // Part of the offer, in the user's own words: only the summary changes, and nothing is saved yet.
    reply = { json: { kind: "accept", transition: "continue", targets: ["summary"] } };
    await send("start with the summary");
    await expect(page.getByRole("button", { name: /^Apply 1 change/ })).toBeVisible();
    expect(refines).toHaveLength(1);
    expect(refines[0].guidance.instruction).toContain("Rewrite only your summary. Change nothing else.");
    await expect(thread(page)).not.toContainText("Principal Engineer");
    await expect(thread(page)).not.toContainText("Nothing is waiting");
    expect((await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data).toEqual(cv);
    await testInfo.attach("copy-offer-accepted", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
  });

  test("a clear request always ends in a button, and \"do that\" works even when the reply forgot the offer", async ({ page, db, e2eUser }, testInfo) => {
    test.skip(!interpret, "Requires the interpreter build");
    const cv = cvFor("Northwind");
    cv.basics.summary = "Backend engineer working with Kotlin and Java.";
    cv.skills = [{ id: "sk", category: "Languages", items: ["Java", "Kotlin"] }];
    const doc = await db.document.create({ data: { userId: e2eUser.id, title: "Northwind CV", template: "aurora", data: JSON.parse(JSON.stringify(cv)) } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    const calls: string[] = [];
    let reply: { status?: number; json: object } = { status: 502, json: { error: "unusable" } };
    await page.route("**/api/occ/chat", route => { calls.push(route.request().postDataJSON().message); return route.fulfill(reply); });
    let refines = 0;
    await page.route("**/api/ai/refine", route => { refines++; return route.fulfill({ json: { ok: true, raw: JSON.stringify({ summary: "Backend engineer delivering services in Kotlin and Java.", skills: [{ ref: 0, items: ["Kotlin", "Java"] }] }) } }); });
    const send = async (text: string) => { await composer(page).fill(text); await composer(page).press("Enter"); };
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await openAt(page);
    await suggested(page).click();

    // Tailoring to a pasted job is a rewrite, not a keyword check, and needs no chat reply.
    await composer(page).fill("Tailor the active CV to the job description below\n\nJob description\nFabrikam is looking for a senior backend engineer.\nResponsibilities: design reliable services.\nRequirements: Kotlin and Java. " + "Build reliable services. ".repeat(45));
    await composer(page).press("Enter");
    await page.getByRole("button", { name: "Attach & continue", exact: true }).click();
    await expect(button("Refine my CV · 1 refine")).toBeVisible();
    await expect(thread(page)).not.toContainText("Comparing the role");
    await send("refine the CV");
    await expect(button("Refine my CV · 1 refine")).toBeVisible();
    await expect(thread(page)).toContainText("I can refine your whole CV next.");
    expect(calls).toEqual([]);

    // Advice only, as reported. The button covers both sections the user named.
    const said = "Improve the summary and tighten the skills section";
    const advice = "Your summary and skills are the best places to tighten alignment with Fabrikam. The summary should foreground backend work.";
    reply = { json: { kind: "answer", transition: "start", text: advice } };
    await send(said);
    await expect(button("Rewrite your summary and your skills · 1 refine")).toBeVisible();
    await testInfo.attach("copy-request", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await testInfo.attach("copy-request-mobile", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 1440, height: 900 });

    // With nothing open and an unusable reply, both messages still lead somewhere.
    await page.getByRole("button", { name: "New chat" }).first().click();
    await suggested(page).click();
    reply = { status: 502, json: { error: "unusable" } };
    await send(said);
    await expect(button("Rewrite your summary and your skills · 1 refine")).toBeVisible();
    await expect(thread(page)).not.toContainText("Please try again");
    expect(refines).toBe(0);
    reply = { json: { kind: "accept", transition: "continue" } };
    await send("Do that");
    await expect(page.getByRole("button", { name: /^Apply 2 changes/ })).toBeVisible();
    expect(refines).toBe(1);
    expect((await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data).toEqual(cv);
  });

  test("a structured offer is accepted whole, and a wider request is offered with its cost first", async ({ page, db, e2eUser }) => {
    test.skip(!interpret, "Requires the interpreter build");
    const cv = cvFor("Northwind");
    cv.basics.summary = "Backend engineer working with Kotlin and Java.";
    const doc = await db.document.create({ data: { userId: e2eUser.id, title: "Northwind CV", template: "aurora", data: JSON.parse(JSON.stringify(cv)) } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    let reply: object = { kind: "answer", transition: "start", text: "Lead with production ownership.", offer: { do: "refine", targets: ["summary"] } };
    await page.route("**/api/occ/chat", route => route.fulfill({ json: reply }));
    let refines = 0;
    await page.route("**/api/ai/refine", route => { refines++; return route.fulfill({ json: { ok: true, raw: JSON.stringify({ summary: "Backend engineer delivering services in Kotlin and Java." }) } }); });
    const send = async (text: string) => { await composer(page).fill(text); await composer(page).press("Enter"); };
    await openAt(page);
    await suggested(page).click();
    await send("How is my summary?");
    await expect(page.getByRole("button", { name: "Rewrite your summary · 1 refine" })).toBeVisible();
    reply = { kind: "accept", transition: "continue", targets: ["summary", "Northwind"] };
    await send("yes, and Northwind too");
    await expect(page.getByRole("button", { name: /^Rewrite your summary and your .*Northwind · 1 refine/ })).toBeVisible();
    expect(refines).toBe(0);
    reply = { kind: "accept", transition: "continue" };
    await send("sounds good");
    await expect(page.getByRole("button", { name: /^Apply 1 change/ })).toBeVisible();
    expect(refines).toBe(1);
  });

  test("the conversation survives an edit: Copilot goes on to what is left and knows what was decided", async ({ page, db, e2eUser }, testInfo) => {
    test.skip(!interpret, "Requires the interpreter build");
    const cv = cvFor("Northwind");
    cv.basics.summary = "Backend engineer working with Kotlin and Java.";
    cv.skills = [{ id: "sk", category: "Languages", items: ["Java", "Kotlin"] }];
    const doc = await db.document.create({ data: { userId: e2eUser.id, title: "Northwind CV", template: "aurora", data: JSON.parse(JSON.stringify(cv)) } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    const calls: { history: { role: string; text: string }[]; description?: string }[] = [];
    let reply: object = { kind: "answer", transition: "start", text: "Lead with ownership.", offer: { do: "refine", targets: ["summary", "skills"] } };
    await page.route("**/api/occ/chat", route => { calls.push(route.request().postDataJSON()); return route.fulfill({ json: reply }); });
    const refines: string[] = [];
    await page.route("**/api/ai/refine", route => { refines.push(route.request().postDataJSON().guidance.instruction);
      return route.fulfill({ json: { ok: true, raw: JSON.stringify({ summary: "Backend engineer delivering services in Kotlin and Java.", skills: [{ ref: 0, items: ["Kotlin", "Java"] }] }) } }); });
    const send = async (text: string) => { await composer(page).fill(text); await composer(page).press("Enter"); };
    await openAt(page);
    await suggested(page).click();
    const job = "Senior backend engineer. Responsibilities include designing services. Requirements: " + "Build reliable services. ".repeat(200) + "Must know Kotlin.";
    await page.getByRole("button", { name: "Tools and attachments" }).click();
    await page.getByRole("menuitem", { name: "Add job description" }).click();
    await page.getByRole("textbox", { name: "Job description" }).fill(job);
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await expect(page.getByRole("group", { name: "Job attachment" })).toHaveCount(0);
    await send("How can I match this job?");
    await expect(page.getByRole("button", { name: "Rewrite your summary and your skills · 1 refine" })).toBeVisible();
    expect(calls[0].description).toContain("Must know Kotlin.");
    await page.getByRole("button", { name: "Only your summary · 1 refine" }).click();
    await page.getByRole("button", { name: /^Apply 1 change/ }).click();
    await page.getByRole("button", { name: "Approve and update Studio" }).click();

    // It goes on by itself, but nothing runs until the user says so.
    const skills = page.getByRole("button", { name: "Rewrite your skills · 1 refine" });
    await expect(skills).toBeVisible();
    await expect(thread(page)).toContainText("I can rewrite your skills next.");
    expect(refines).toHaveLength(1);
    await testInfo.attach("copy-next", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });

    reply = { kind: "accept", transition: "continue" };
    await send("go on then");
    const history = calls[1].history.map(t => t.text).join("\n");
    expect(history).toContain("How can I match this job?");
    expect(history).toContain("[approved: Summary: \"Backend engineer delivering services");
    await expect.poll(() => refines.length).toBe(2);
    expect(refines[1]).toContain("Rewrite only your skills.");
    const apply = page.getByRole("button", { name: /^Apply 1 change/ }).last();
    await expect(apply).toBeEnabled();
    await apply.click();
    const approval = page.getByRole("region", { name: "Confirm CV changes" });
    await approval.getByRole("button", { name: "Cancel" }).click();
    await expect(thread(page)).toContainText("You declined these changes");
    reply = { kind: "answer", transition: "start", text: "Understood." };
    await send("Leave the skills as they are");
    await expect.poll(() => calls.length).toBe(3);
    expect(calls[2].history.map(t => t.text).join("\n")).toContain("[declined: ");

    // Approving the last part finishes the recommendation with a check against the job.
    await apply.click();
    await approval.getByRole("button", { name: "Approve and update Studio" }).click();
    await expect(thread(page)).toContainText("That covers everything I suggested.");
    await expect(page.getByRole("group", { name: "Suggested action" })).toContainText("Check keyword coverage");
    await testInfo.attach("copy-finish", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
  });

  test("used suggestions never answer a question, and Refine always offers Refine", async ({ page, db, e2eUser }, testInfo) => {
    test.skip(!interpret, "Requires the interpreter build");
    const cv = cvFor("Northwind");
    cv.basics.summary = "Backend engineer working with Kotlin and Java.";
    const doc = await db.document.create({ data: { userId: e2eUser.id, title: "Northwind CV", template: "aurora", data: JSON.parse(JSON.stringify(cv)) } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    const calls: { message: string; state?: string }[] = [];
    // The model keeps misreading every message as a choice, as it did for the reported question.
    let reply: object = { kind: "select", transition: "continue", picks: [1] };
    await page.route("**/api/occ/chat", route => { calls.push(route.request().postDataJSON()); return route.fulfill({ json: reply }); });
    await page.route("**/api/ai/refine", route => route.fulfill({ json: { ok: true, raw: JSON.stringify({ summary: "Backend engineer in Kotlin and Java." }) } }));
    const send = async (text: string) => { await composer(page).fill(text); await composer(page).press("Enter"); };
    const refine = page.getByRole("button", { name: "Refine my CV · 1 refine" });
    await openAt(page);
    await suggested(page).click();
    await send("Refine");
    await refine.click();
    expect(calls).toHaveLength(0);
    await page.getByRole("button", { name: /^Apply 1 change/ }).click();
    await page.getByRole("button", { name: "Approve and update Studio" }).click();
    await expect(thread(page)).toContainText("Approved changes applied to your Studio CV.");

    await send("What do you think about the summary for a Staff Backend Engineer?");
    await expect(thread(page)).toContainText("haven’t applied them. Would you like new ones?");
    await expect(refine).toBeVisible();
    expect(calls).toHaveLength(1);
    expect(calls[0].state ?? "").not.toContain("suggestions");
    await testInfo.attach("compare-stale-suggestions", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });

    reply = { kind: "answer", transition: "start", text: "It reads senior rather than staff." };
    await send("What do you think about the summary for a Staff Backend Engineer?");
    await expect(thread(page)).toContainText("It reads senior rather than staff.");
    await send("Refine");
    await expect(refine.or(page.getByRole("button", { name: /^Rewrite your summary/ }))).toBeVisible();
    expect(calls).toHaveLength(2);
    await expect(thread(page)).not.toContainText("Run CV Review or Refine again");
  });

  test("saving a new version keeps the chat on the active CV", async ({ page, db, e2eUser }) => {
    const doc = await save(db, e2eUser.id, "Northwind CV", "Northwind");
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    await stubChoice(page);
    await openAt(page);
    await suggested(page).click();
    await page.getByRole("button", { name: "▦ CV" }).click();
    await page.getByRole("button", { name: "Save as new version" }).click();
    await expect(thread(page)).toContainText("still working on your active CV");
    await expect(attached(page)).toHaveText("Northwind CV");
    await composer(page).fill(BULLET_COMPARISON);
    await composer(page).press("Enter");
    await page.getByRole("button", { name: /^Apply 1 change/ }).click();
    await page.getByRole("button", { name: "Approve and update Studio" }).click();
    await expect(thread(page)).toContainText("Approved changes applied to your Studio CV.");
    await expect(thread(page)).toContainText("✓ Applied to your active CV");
    const docs = await db.document.findMany({ where: { userId: e2eUser.id } });
    expect(docs).toHaveLength(2);
    expect(JSON.stringify(docs.find(d => d.id === doc.id)!.data)).toContain("latency by 41%");
    expect(JSON.stringify(docs.find(d => d.id !== doc.id)!.data)).not.toContain("latency by 41%");
  });

  test("a chat about a separate copy says so, keeps its changes in Compare, and can make the copy active", async ({ page, db, e2eUser }, testInfo) => {
    const active = await save(db, e2eUser.id, "Active CV", "Acme Payments");
    const copy = await save(db, e2eUser.id, "Northwind — tailored CV", "Northwind");
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: active.id } });
    // A chat saved before this fix: it is attached to the copy, not to the active CV.
    await db.occConversation.create({ data: { userId: e2eUser.id, title: "Older chat", cvDocumentId: copy.id,
      messages: { create: [{ sender: "you", text: "Hello", sequence: 0 }] } } });
    await stubChoice(page);
    await openAt(page);
    await page.getByRole("button", { name: /^Older chat/ }).first().click();
    await expect(attached(page)).toHaveText("Northwind — tailored CV");
    await composer(page).fill(BULLET_COMPARISON);
    await composer(page).press("Enter");
    await page.getByRole("button", { name: /^Apply 1 change/ }).click();
    await expect(thread(page)).toContainText("Not in your active CV");
    const panel = page.getByRole("complementary", { name: "Working CV preview" });
    await expect(panel).toContainText("This is not your active CV");
    await testInfo.attach("copy-panel", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await panel.getByRole("button", { name: "Compare", exact: true }).click();
    await expect(panel.locator(".or-diff__new")).toContainText("latency by 41%");
    await expect(panel).toContainText("only in this chat’s draft");
    await testInfo.attach("copy-compare", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await testInfo.attach("copy-compare-mobile", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await panel.getByRole("button", { name: "Back to CV" }).click();
    await expect(page.locator("#copilot-cv-paper")).toContainText("latency by 41%");
    await panel.getByRole("button", { name: "Save and make active" }).click();
    await expect(thread(page)).toContainText("is now the active CV here and in CV Studio");
    expect((await db.user.findUniqueOrThrow({ where: { id: e2eUser.id } })).activeDocumentId).toBe(copy.id);
    expect(JSON.stringify((await db.document.findUniqueOrThrow({ where: { id: copy.id } })).data)).toContain("latency by 41%");
    expect((await db.document.findUniqueOrThrow({ where: { id: active.id } })).data).toEqual(cvFor("Acme Payments"));
    expect(await db.document.count({ where: { userId: e2eUser.id } })).toBe(2);
  });

  test("a reopened chat about the active CV works on the active CV", async ({ page, db, e2eUser }) => {
    const doc = await save(db, e2eUser.id, "Northwind CV", "Northwind");
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    await db.occConversation.create({ data: { userId: e2eUser.id, title: "Older chat", cvDocumentId: doc.id,
      messages: { create: [{ sender: "you", text: "Hello", sequence: 0 }] } } });
    await stubChoice(page);
    await openAt(page);
    await page.getByRole("button", { name: /^Older chat/ }).first().click();
    await expect(attached(page)).toHaveText("Northwind CV");
    await composer(page).fill(BULLET_COMPARISON);
    await composer(page).press("Enter");
    await page.getByRole("button", { name: /^Apply 1 change/ }).click();
    await page.getByRole("button", { name: "Approve and update Studio" }).click();
    await expect(thread(page)).toContainText("Approved changes applied to your Studio CV.");
    expect(JSON.stringify((await db.document.findUniqueOrThrow({ where: { id: doc.id } })).data)).toContain("latency by 41%");
    expect(await db.document.count({ where: { userId: e2eUser.id } })).toBe(1);
  });

  test("Compare says when nothing has changed", async ({ page, db, e2eUser }) => {
    const doc = await save(db, e2eUser.id, "Northwind CV", "Northwind");
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: doc.id } });
    await openAt(page);
    await suggested(page).click();
    await composer(page).fill("Compare changes");
    await composer(page).press("Enter");
    await expect(thread(page)).toContainText("hasn’t changed since you added it");
  });
});
