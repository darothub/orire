import { test, expect, signIn } from "./fixtures";
import { Document, Packer, Paragraph } from "docx";
import { sampleCV } from "../src/lib/cv/sample";
import { createReservationService } from "../src/modules/billing/infrastructure/reservations";

const publicV4 = process.env.ORIRE_V4_ENABLED === "true" && process.env.ORIRE_V4_ROLLOUT_MODE === "public";
const aiOn = process.env.ORIRE_OCC_ENABLED === "true";
const description = "A senior engineer responsible for designing reliable Java payment services.";
const cv = "Experienced software engineer designing reliable Java payment services.";
const question = "Describe your approach to reliable payment services.";
const answer = "I use integration tests and investigate failure scenarios before deploying.";
const month = () => new Date().toISOString().slice(0, 7);

test.describe("V4 OCC authoritative entitlement", () => {
  test.skip(!publicV4, "Requires isolated public V4 server");
  for (const plan of ["free", "pro", "career"] as const) {
    test(`${plan}: retained data, advanced intelligence and AI access`, async ({ page, db, e2eUser }) => {
      await db.user.update({ where: { id: e2eUser.id }, data: { emailVerified: new Date() } });
      await db.entitlement.create({ data: { userId: e2eUser.id, plan } });
      await signIn(page);
      expect((await page.request.get("/api/occ/versions")).status()).toBe(200);
      expect((await page.request.get("/api/occ/applications")).status()).toBe(200);
      expect((await page.request.get("/api/occ/conversations")).status()).toBe(aiOn && plan === "career" ? 200 : 403);
      expect((await page.request.post("/api/occ/match", { data: { cv, description } })).status()).toBe(aiOn && plan === "career" ? 200 : 403);
      // Invalid input reaches validation only after the authoritative access gate.
      expect((await page.request.post("/api/occ/chat", { data: {} })).status()).toBe(aiOn ? 400 : 403);
      expect((await page.request.post("/api/occ/advise", { data: {} })).status()).toBe(aiOn && plan === "career" ? 400 : 403);
      expect((await page.request.post("/api/occ/interview", { data: {} })).status()).toBe(aiOn ? 400 : 403);
      if (!aiOn) {
        expect(await db.usageCounter.count({ where: { userId: e2eUser.id } })).toBe(0);
      }
    });
  }

  for (const plan of ["free", "pro"] as const) {
    test(`${plan}: exhausted chat allowance denies before provider call`, async ({ page, db, e2eUser }) => {
      test.skip(!aiOn, "Requires AI feature enabled");
      await db.user.update({ where: { id: e2eUser.id }, data: { emailVerified: new Date() } });
      await db.entitlement.create({ data: { userId: e2eUser.id, plan } });
      const period = plan === "free" ? "lifetime" : month();
      const count = plan === "free" ? 2 : 30;
      await db.usageCounter.create({ data: { userId: e2eUser.id, metric: "chat", period, count } });
      await signIn(page);
      const response = await page.request.post("/api/occ/chat", { data: { message: "How can I prepare for my next interview?" } });
      expect(response.status()).toBe(402);
      expect((await response.json()).code).toBe("no-runs");
      expect((await db.usageCounter.findUnique({ where: { userId_metric_period: { userId: e2eUser.id, metric: "chat", period } } }))?.count).toBe(count);
    });
  }

  test("simultaneous Free simulation reservations cannot exceed one lifetime credit", async ({ db, e2eUser }) => {
    test.skip(!aiOn, "Requires AI feature enabled");
    // Run the real transactional admission used by the route, without a provider
    // request. Production-mode browser CI must never enable fake provider keys.
    const ledger = createReservationService(db);
    const results = await Promise.all([
      ledger.reserve(e2eUser.id, "simulate", "free"),
      ledger.reserve(e2eUser.id, "simulate", "free"),
    ]);
    const accepted = results.filter(result => result !== null);
    expect(accepted).toHaveLength(1);
    expect((await db.usageCounter.findUnique({ where: { userId_metric_period: { userId: e2eUser.id, metric: "simulate", period: "lifetime" } } }))?.count).toBe(1);
    expect(await ledger.refund(e2eUser.id, accepted[0]!.id)).toBe(true);
    expect(await ledger.refund(e2eUser.id, accepted[0]!.id)).toBe(false);
    expect((await db.usageCounter.findUnique({ where: { userId_metric_period: { userId: e2eUser.id, metric: "simulate", period: "lifetime" } } }))?.count).toBe(0);
    expect(await ledger.reserve(e2eUser.id, "simulate", "free")).not.toBeNull();
  });

  test("Free interview questions and feedback are denied", async ({ page, db, e2eUser }) => {
    test.skip(!aiOn, "Requires AI feature enabled");
    await db.user.update({ where: { id: e2eUser.id }, data: { emailVerified: new Date() } });
    await signIn(page);
    for (const data of [
      { mode: "question", description, turnIndex: 0 },
      { mode: "feedback", description, question, answer, turnIndex: 0 },
    ]) {
      const response = await page.request.post("/api/occ/interview", { data });
      expect(response.status()).toBe(402);
      expect((await response.json()).code).toBe("plan");
    }
  });

  test("Pro interview question allowance cannot be exceeded", async ({ page, db, e2eUser }) => {
    test.skip(!aiOn, "Requires AI feature enabled");
    await db.user.update({ where: { id: e2eUser.id }, data: { emailVerified: new Date() } });
    await db.entitlement.create({ data: { userId: e2eUser.id, plan: "pro" } });
    const period = month();
    await db.usageCounter.create({ data: { userId: e2eUser.id, metric: "interview", period, count: 15 } });
    await signIn(page);
    const response = await page.request.post("/api/occ/interview", { data: { mode: "question", description, turnIndex: 0 } });
    expect(response.status()).toBe(402);
    expect((await response.json()).code).toBe("plan");
    expect((await db.usageCounter.findUnique({ where: { userId_metric_period: { userId: e2eUser.id, metric: "interview", period } } }))?.count).toBe(15);
  });
});


test.describe("V4 applied CV previews", () => {
  test.skip(!publicV4 || !aiOn, "Requires public V4 with AI enabled");
  for (const viewport of ["desktop", "mobile"] as const) {
    for (const tool of ["simulate", "refine"] as const) {
      test(`${tool} shows the real updated CV after applying changes (${viewport})`, async ({ page, db, e2eUser }, testInfo) => {
        await db.user.update({ where: { id: e2eUser.id }, data: { emailVerified: new Date() } });
        const source = { ...sampleCV, certifications: [], order: sampleCV.order.filter((key) => key !== "certifications") };
        const document = await db.document.create({ data: { userId: e2eUser.id, title: "Test preview CV", data: JSON.parse(JSON.stringify(source)) } });
        await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: document.id } });
        await signIn(page);
        await page.setViewportSize(viewport === "desktop" ? { width: 1440, height: 900 } : { width: 390, height: 844 });
        const ideal = { ...sampleCV, basics: { ...sampleCV.basics, fullName: "Ideal Candidate" }, skills: [...sampleCV.skills, { id: "additional-skill", category: "Tools", items: ["Kubernetes"] }] };
        const rewrittenSummary = "Product designer with 8+ years shaping fintech and healthcare products.";
        const proposedSummary = "Product designer pairing rigorous research with a strong craft bar.";
        const proposedBullet = "Built accessibility patterns used across three squads.";
        await page.route("**/api/ai/simulate", (route) => route.fulfill({ json: { ok: true, raw: JSON.stringify(ideal) } }));
        await page.route("**/api/ai/retone", (route) => route.fulfill({ json: { ok: true, raw: JSON.stringify({ summary: rewrittenSummary }) } }));
        await page.route("**/api/ai/refine", (route) => route.fulfill({ json: { ok: true, raw: JSON.stringify({ summary: proposedSummary, experience: [{ ref: 0, highlights: [source.experience[0].highlights[0], proposedBullet, source.experience[0].highlights[2]] }] }) } }));
        await page.goto("/app/studio/simulate");
        const consent = page.getByRole("dialog", { name: "Cookie consent" });
        // The form is server-rendered. Wait for hydration and the seeded CV
        // before filling it so initialisation cannot clear the job text.
        await consent.getByRole("button", { name: "Decline", exact: true }).click();
        await expect(consent).toBeHidden();
        await expect(page.getByText("Using: Test preview CV", { exact: true })).toBeVisible();
        const job = page.getByPlaceholder("Paste the full job posting here.");
        const posting = "Senior product designer with research, accessibility and Kubernetes experience.";
        await job.fill(posting);
        await expect(job).toHaveValue(posting);
        const run = page.getByRole("button", { name: "Run simulation", exact: true });
        await expect(run).toBeEnabled();
        await run.click();
        await expect(page.getByRole("heading", { name: "Biggest wins" })).toBeVisible();
        const dialog = page.getByRole("dialog", { name: "Current CV preview" });
        const paper = dialog.locator(".paper");
        const close = dialog.getByRole("button", { name: "Close CV preview" });
        async function expectCenteredPreview() {
          await expect.poll(() => dialog.evaluate((element) => {
            const rect = element.getBoundingClientRect();
            return Math.max(
              Math.abs(rect.left + rect.width / 2 - window.innerWidth / 2),
              Math.abs(rect.top + rect.height / 2 - window.innerHeight / 2),
            );
          })).toBeLessThan(2);
        }
        if (tool === "simulate") {
          await page.getByRole("button", { name: "Add skill", exact: true }).click();
          await expect(dialog).toBeVisible();
          await expect(paper).toBeVisible();
          await expectCenteredPreview();
          await expect(paper).toContainText("Kubernetes");
          await expect(paper).toContainText(source.basics.fullName);
          await expect(paper).not.toContainText("Ideal Candidate");
          await testInfo.attach(`simulate-applied-skill-${viewport}`, { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
          await close.click();
          await expect(dialog).toBeHidden();
          await page.getByRole("button", { name: "Add section", exact: true }).click();
          await expect(dialog).toBeVisible();
          await expect(dialog.getByRole("status")).toContainText("section added");
          await expect(paper).toContainText("Kubernetes");
          await close.click();
          await page.getByRole("button", { name: "Preview rewrite", exact: true }).click();
          await page.getByRole("button", { name: "Apply to my CV", exact: true }).click();
          await expect(dialog).toBeVisible();
          await expect(paper).toBeVisible();
          await expectCenteredPreview();
          await expect(paper).toContainText(rewrittenSummary);
          await testInfo.attach(`simulate-applied-rewrite-${viewport}`, { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
        } else {
          await page.getByRole("link", { name: "Refine", exact: true }).click();
          await page.getByRole("button", { name: "Run Refine", exact: true }).click();
          const proposed = page.getByRole("region", { name: "CV after the changes" });
          await expect(proposed).toContainText(proposedSummary);
          await expect(proposed).toContainText(proposedBullet);
          await page.locator(".v4-change").filter({ has: page.getByText("Summary", { exact: true }) }).getByRole("button", { name: "Skip", exact: true }).click();
          await expect(proposed).toContainText(source.basics.summary);
          await expect(proposed).not.toContainText(proposedSummary);
          await expect(proposed).toContainText(proposedBullet);
          await proposed.getByText("Preview of selected changes").scrollIntoViewIfNeeded();
          await testInfo.attach(`refine-selected-preview-${viewport}`, { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
          await page.getByRole("button", { name: "Apply 1 change", exact: true }).click();
          await expect(dialog).toBeVisible();
          await expect(paper).toBeVisible();
          await expectCenteredPreview();
          await expect(paper).toContainText(source.basics.summary);
          await expect(paper).toContainText(proposedBullet);
          await expect(paper).not.toContainText(proposedSummary);
          await testInfo.attach(`refine-applied-preview-${viewport}`, { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
        }
        await close.click();
        await expect(dialog).toBeHidden();
        await page.getByRole("button", { name: "Preview CV", exact: true }).click();
        await expect(dialog).toBeVisible();
        await expect(paper).toContainText(tool === "simulate" ? rewrittenSummary : proposedBullet);
        await close.click();
        await page.getByRole("link", { name: "Edit", exact: true }).click();
        await expect(page.getByRole("region", { name: "CV preview" })).toContainText(tool === "simulate" ? rewrittenSummary : proposedBullet);
      });
    }
  }
});

test.describe("V4 direct CV import independent of OCC", () => {
  test.skip(!publicV4, "Requires isolated public V4 server");
  for (const entry of ["studio", "library"] as const) {
    test(`import a new private CV from ${entry} and preserve existing versions`, async ({ page, db, e2eUser }, testInfo) => {
      await db.user.update({ where: { id: e2eUser.id }, data: { emailVerified: new Date() } });
      if (entry === "library") {
        const old = await db.document.create({ data: { userId: e2eUser.id, title: "Existing CV", data: JSON.parse(JSON.stringify(sampleCV)) } });
        await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: old.id } });
      }
      await signIn(page);
      await page.setViewportSize(entry === "studio" ? { width: 1440, height: 900 } : { width: 390, height: 844 });
      await page.goto(`/app/${entry}`);
      const consent = page.getByRole("dialog", { name: "Cookie consent" });
      await consent.getByRole("button", { name: "Decline", exact: true }).click();
      await expect(consent).toBeHidden();
      const upload = page.getByRole("button", { name: "Upload new CV", exact: true });
      await upload.click();
      const dialog = page.getByRole("dialog", { name: "Upload new CV" });
      await expect(dialog).toBeVisible();
      const submit = dialog.getByRole("button", { name: "Import CV", exact: true });
      const browse = dialog.getByRole("button", { name: "Browse files", exact: true });
      const picker = dialog.locator('input[type="file"]');
      await expect(submit).toBeDisabled();
      await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toHaveCount(0);
      // Compare both visual bounds in the same frame: the dialog animates its
      // scale on entry, while clientWidth reports untransformed layout pixels.
      await expect.poll(() => submit.evaluate((button) => {
        const form = button.closest("form")!.getBoundingClientRect();
        const bounds = button.getBoundingClientRect();
        return Math.max(Math.abs(bounds.left - form.left), Math.abs(bounds.right - form.right));
      })).toBeLessThan(2);
      await testInfo.attach(`import-${entry}-dialog`, { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
      await dialog.getByRole("button", { name: "Close upload dialog" }).click();
      await expect(dialog).toBeHidden();
      await upload.click();
      await expect(dialog).toBeVisible();
      await picker.setInputFiles({ name: "invalid.png", mimeType: "image/png", buffer: Buffer.from("invalid") });
      await expect(dialog.getByRole("alert")).toContainText("Choose a PDF, DOCX or TXT file.");
      await expect(submit).toBeDisabled();
      await picker.setInputFiles({ name: "oversized.txt", mimeType: "text/plain", buffer: Buffer.alloc(1024 * 1024 + 1, 65) });
      await expect(dialog.getByRole("alert")).toContainText("up to 1 MB");
      await expect(submit).toBeDisabled();
      const chooserPromise = page.waitForEvent("filechooser");
      await browse.focus();
      await browse.press("Enter");
      const chooser = await chooserPromise;
      await chooser.setFiles({ name: "sample.txt", mimeType: "text/plain", buffer: Buffer.from("Sample CV") });
      await expect(dialog.getByText("sample.txt", { exact: true })).toBeVisible();
      await expect(submit).toBeEnabled();
      const replacementPromise = page.waitForEvent("filechooser");
      await dialog.getByRole("button", { name: "Choose a different file" }).click();
      const replacement = await replacementPromise;
      await replacement.setFiles({ name: "replacement.txt", mimeType: "text/plain", buffer: Buffer.from("Other CV") });
      await expect(dialog.getByText("replacement.txt", { exact: true })).toBeVisible();
      await dialog.getByRole("button", { name: "Remove selected file" }).click();
      await expect(submit).toBeDisabled();
      await expect(browse).toBeVisible();
      const original = await db.document.findMany({ where: { userId: e2eUser.id } });
      const file = await Packer.toBuffer(new Document({ sections: [{ children: [
        new Paragraph("Jane Example"), new Paragraph("Software Engineer"),
        new Paragraph("Professional Experience"), new Paragraph("Software Engineer at Example Ltd"),
        new Paragraph("Skills"), new Paragraph("Java, SQL"),
      ] }] }));
      const docxMime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      if (entry === "library") {
        const transfer = await page.evaluateHandle(({ bytes, mime }) => {
          const data = new DataTransfer();
          data.items.add(new File([new Uint8Array(bytes)], "new-candidate.docx", { type: mime }));
          return data;
        }, { bytes: Array.from(file), mime: docxMime });
        await browse.dispatchEvent("dragenter", { dataTransfer: transfer });
        await expect(browse).toContainText("Drop your CV to select it");
        await browse.dispatchEvent("drop", { dataTransfer: transfer });
        await transfer.dispose();
      } else {
        await picker.setInputFiles({ name: "new-candidate.docx", mimeType: docxMime, buffer: file });
      }
      await expect(dialog.getByText("new-candidate.docx", { exact: true })).toBeVisible();
      await expect(submit).toBeEnabled();
      await testInfo.attach(`import-${entry}-selected`, { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
      await submit.click();
      await expect(dialog.getByRole("status")).toContainText("saved as a new private version", { timeout: 20_000 });
      await testInfo.attach(`import-${entry}-success`, { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
      const imported = await db.document.findFirstOrThrow({ where: { userId: e2eUser.id, title: "new-candidate" } });
      expect(imported.shareToken).toBeNull();
      for (const previous of original) expect(await db.document.findUnique({ where: { id: previous.id } })).toEqual(previous);
      expect(await db.usageCounter.count({ where: { userId: e2eUser.id } })).toBe(0);
      await dialog.getByRole("button", { name: "Open in Studio", exact: true }).click();
      await expect(page).toHaveURL(/\/app\/studio$/);
      await expect(page.getByRole("region", { name: "CV preview" })).toContainText("Jane Example", { timeout: 20_000 });
      expect((await db.user.findUniqueOrThrow({ where: { id: e2eUser.id } })).activeDocumentId).toBe(imported.id);
      await testInfo.attach(`import-${entry}-studio`, { body: await page.screenshot(), contentType: "image/png" });
    });
  }
});

test.describe("V4 Refine job-description navigation", () => {
  test.skip(!publicV4, "Requires isolated public V4 server");
  for (const viewport of ["desktop", "mobile"] as const) {
    test(`Refine opens the job editor with a saved simulation (${viewport})`, async ({ page, db, e2eUser }, testInfo) => {
      await db.user.update({ where: { id: e2eUser.id }, data: { emailVerified: new Date() } });
      const document = await db.document.create({ data: { userId: e2eUser.id, title: "Test CV", data: JSON.parse(JSON.stringify(sampleCV)) } });
      await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: document.id } });
      await signIn(page);
      await page.setViewportSize(viewport === "desktop" ? { width: 1440, height: 900 } : { width: 390, height: 844 });
      const firstJob = "Senior product designer with accessibility and research experience.";
      const nextJob = "Lead product designer experienced in design systems and mentoring.";
      const requests: string[] = [];
      await page.route("**/api/ai/simulate", async (route) => {
        requests.push(route.request().postDataJSON().jobDescription);
        await route.fulfill({ json: { ok: true, raw: JSON.stringify(sampleCV) } });
      });
      await page.goto("/app/studio/refine");
      const consent = page.getByRole("dialog", { name: "Cookie consent" });
      await consent.getByRole("button", { name: "Decline", exact: true }).click();
      await expect(consent).toBeHidden();
      await page.getByRole("link", { name: "Add a job description", exact: true }).click();
      const input = page.getByPlaceholder("Paste the full job posting here.");
      const run = page.getByRole("button", { name: "Run simulation", exact: true });
      await expect(input).toBeVisible();
      await input.fill(firstJob);
      await page.getByPlaceholder("For example: Stripe, Senior Frontend").fill("First role");
      await run.click();
      await expect(page.getByRole("tab", { name: "First role", exact: true })).toBeVisible();
      await expect(page).toHaveURL(/\/app\/studio\/simulate$/);
      await expect(input).toHaveCount(0);
      await page.getByRole("link", { name: "Refine", exact: true }).click();
      await page.getByRole("link", { name: "Change job description", exact: true }).click();
      await expect(input).toBeVisible();
      await expect(input).toHaveValue(firstJob);
      await expect(run).toBeEnabled();
      expect(requests).toEqual([firstJob]);
      await testInfo.attach(`refine-change-job-${viewport}`, { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
      await page.getByRole("button", { name: "Keep current target", exact: true }).click();
      await expect(page).toHaveURL(/\/app\/studio\/simulate$/);
      await expect(page.getByRole("tab", { name: "First role", exact: true })).toBeVisible();
      await page.getByRole("link", { name: "Refine", exact: true }).click();
      await page.getByRole("link", { name: "Change job description", exact: true }).click();
      await expect(input).toHaveValue(firstJob);
      await input.fill(nextJob);
      await page.getByPlaceholder("For example: Stripe, Senior Frontend").fill("Next role");
      await run.click();
      await expect(page.getByRole("tab", { name: "Next role", exact: true })).toBeVisible();
      await expect(page.getByRole("tab", { name: "First role", exact: true })).toBeVisible();
      await expect(page).toHaveURL(/\/app\/studio\/simulate$/);
      expect(requests).toEqual([firstJob, nextJob]);
      await page.getByRole("link", { name: "Refine", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Refine for Next role" })).toBeVisible();
    });
  }
});
