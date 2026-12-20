import { test, expect, signIn, waitForShell } from "./fixtures";
import { addSessionCookie } from "./session";

const mode = process.env.ORIRE_V4_ROLLOUT_MODE;
const paths = ["/occ", "/occ/preview", "/occ/v4"];
test.describe("Retired OCC entry points", () => {
  test.skip(!["off", "beta", "public"].includes(mode ?? ""), "Requires rollout matrix");

  test("anonymous and unverified legacy Career accounts cannot enter retired routes", async ({ page, db, e2eUser }) => {
    for (const path of paths) expect((await page.request.get(path, { maxRedirects: 0 })).status(), path).toBe(404);
    await db.entitlement.create({ data: { userId: e2eUser.id, plan: "career" } });
    await signIn(page);
    for (const path of paths) expect((await page.request.get(path, { maxRedirects: 0 })).status(), path).toBe(404);
  });

  test("verified non-allowlisted accounts follow rollout, not the historical Career plan", async ({ page, db, e2eUser }) => {
    await db.user.update({ where: { id: e2eUser.id }, data: { emailVerified: new Date() } });
    await signIn(page);
    for (const path of paths) {
      const response = await page.request.get(path, { maxRedirects: 0 });
      expect(response.status(), path).toBe(mode === "public" ? 307 : 404);
      if (mode === "public") expect(response.headers().location).toBe("/app/copilot");
    }
  });

  test("allowlisted identity follows strict V4 access and rejects a stale session", async ({ page, db, e2eUser }) => {
    const email = "v4-beta-ci@orire.test";
    await db.user.update({ where: { id: e2eUser.id }, data: { email, emailVerified: new Date() } });
    await addSessionCookie(page.context(), { ...e2eUser, email });
    for (const path of paths) {
      const response = await page.request.get(path, { maxRedirects: 0 });
      expect(response.status(), path).toBe(mode === "off" ? 404 : 307);
      if (mode !== "off") expect(response.headers().location).toBe("/app/copilot");
    }
    await db.user.update({ where: { id: e2eUser.id }, data: { email: e2eUser.email } });
    for (const path of paths) expect((await page.request.get(path, { maxRedirects: 0 })).status(), path).toBe(404);
  });

  test("Classic workspace remains usable without a standalone launcher", async ({ page, db, e2eUser }, testInfo) => {
    await db.entitlement.create({ data: { userId: e2eUser.id, plan: "career" } });
    await db.user.update({ where: { id: e2eUser.id }, data: { emailVerified: new Date() } });
    await signIn(page);
    await page.goto("/?classic=1");
    await waitForShell(page);
    await expect(page.getByRole("link", { name: "Open Orire Career Copilot" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Open the Orire v4 Home preview" })).toHaveCount(0);
    await expect(page.locator('a[href="/occ"], a[href="/occ/preview"], a[href="/occ/v4"]')).toHaveCount(0);
    await testInfo.attach("classic-workspace-after-launcher-retirement", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
  });

  test("authorized bookmark opens integrated Copilot on desktop and mobile", async ({ page, db, e2eUser }, testInfo) => {
    test.skip(mode !== "public", "Public mode browser evidence");
    await db.user.update({ where: { id: e2eUser.id }, data: { emailVerified: new Date() } });
    await signIn(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/occ/v4");
    await expect(page).toHaveURL(/\/app\/copilot$/);
    const composer = page.getByRole("textbox", { name: "Message the Career Copilot" });
    await expect(composer).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Career Copilot" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Close Copilot" })).toBeVisible();
    const consent = page.getByRole("dialog", { name: "Cookie consent" });
    await consent.getByRole("button", { name: "Decline", exact: true }).click();
    await expect(consent).toBeHidden();
    await testInfo.attach("integrated-copilot-desktop", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(composer).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await testInfo.attach("integrated-copilot-mobile", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
  });
});
