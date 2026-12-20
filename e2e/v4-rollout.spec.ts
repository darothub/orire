import { test, expect, signIn } from "./fixtures";
import { addSessionCookie } from "./session";

const mode = process.env.ORIRE_V4_ROLLOUT_MODE;
test.describe("V4 rollout containment", () => {
  test.skip(!["off", "beta", "public"].includes(mode ?? ""), "Run via explicit rollout CI matrix");

  test("anonymous and unverified accounts cannot enter V4", async ({ page }) => {
    expect((await page.request.get("/enter", { headers: { Accept: "application/json" } })).status()).toBe(200);
    expect(await (await page.request.get("/enter", { headers: { Accept: "application/json" } })).json()).toEqual({ to: null });
    await signIn(page);
    expect(await (await page.request.get("/enter", { headers: { Accept: "application/json" } })).json()).toEqual({ to: null });
  });

  test("verified non-allowlisted account follows the explicit mode", async ({ page, db, e2eUser }) => {
    await db.user.update({ where: { id: e2eUser.id }, data: { emailVerified: new Date() } });
    await signIn(page);
    const result = await page.request.get("/enter", { headers: { Accept: "application/json" } });
    expect(await result.json()).toEqual({ to: mode === "public" ? "/app" : null });
    const applications = await page.request.get("/api/occ/applications");
    expect(applications.status()).toBe(mode === "public" ? 200 : 403);
  });

  test("legacy-only Career access cannot authorize retained V4 APIs", async ({ page, db, e2eUser }) => {
    await db.user.update({ where: { id: e2eUser.id }, data: { emailVerified: new Date() } });
    await db.entitlement.create({ data: { userId: e2eUser.id, plan: "career" } });
    await signIn(page);
    expect((await page.request.get("/api/occ/access")).status()).toBe(404);
    expect((await page.request.get("/api/occ/versions")).status()).toBe(mode === "public" ? 200 : 403);
    expect((await page.request.get("/api/v4/cv-resources")).status()).toBe(mode === "public" ? 200 : 403);
    expect((await page.request.get("/api/v4/workspace-job")).status()).toBe(mode === "public" ? 200 : 403);
    expect((await page.request.get("/api/occ/conversations")).status()).toBe(mode === "public" ? 200 : 403);
    const result = await page.request.get("/enter", { headers: { Accept: "application/json" } });
    expect(await result.json()).toEqual({ to: mode === "public" ? "/app" : null });
  });

  test("stale session email cannot authorize V4", async ({ page, db, e2eUser }) => {
    await db.user.update({ where: { id: e2eUser.id }, data: { emailVerified: new Date() } });
    await signIn(page);
    await db.user.update({ where: { id: e2eUser.id }, data: { email: "changed-" + e2eUser.email } });
    expect(await (await page.request.get("/enter", { headers: { Accept: "application/json" } })).json()).toEqual({ to: null });
    expect((await page.request.get("/api/occ/versions")).status()).toBe(403);
    expect((await page.request.get("/api/v4/cv-resources")).status()).toBe(403);
    expect((await page.request.get("/api/v4/workspace-job")).status()).toBe(403);
    expect((await page.request.get("/api/occ/conversations")).status()).toBe(403);
  });

  test("exact verified beta identity is eligible only in beta or public mode", async ({ page, db, e2eUser }) => {
    const email = "v4-beta-ci@orire.test";
    await db.user.update({ where: { id: e2eUser.id }, data: { email, emailVerified: new Date() } });
    await addSessionCookie(page.context(), { ...e2eUser, email });
    expect((await page.request.get("/api/occ/versions")).status()).toBe(mode === "off" ? 403 : 200);
    expect((await page.request.get("/api/v4/cv-resources")).status()).toBe(mode === "off" ? 403 : 200);
    expect((await page.request.get("/api/v4/workspace-job")).status()).toBe(mode === "off" ? 403 : 200);
    expect(await (await page.request.get("/enter", { headers: { Accept: "application/json" } })).json()).toEqual({ to: mode === "off" ? null : "/app" });
  });

  test("unverified legacy Career identity cannot inherit retained API access", async ({ page, db, e2eUser }) => {
    await db.entitlement.create({ data: { userId: e2eUser.id, plan: "career" } });
    await signIn(page);
    for (const url of ["/api/occ/versions", "/api/occ/applications", "/api/occ/conversations", "/api/v4/cv-resources"]) {
      expect((await page.request.get(url)).status(), url).toBe(403);
      expect((await page.request.post(url, { data: {} })).status(), url).toBe(403);
    }
    expect((await page.request.get("/api/v4/workspace-job")).status()).toBe(403);
    expect((await page.request.put("/api/v4/workspace-job", { data: {} })).status()).toBe(403);
    for (const url of ["/api/occ/chat", "/api/occ/interview", "/api/occ/advise", "/api/occ/match"]) {
      expect((await page.request.post(url, { data: {} })).status(), url).toBe(403);
    }
  });
});
