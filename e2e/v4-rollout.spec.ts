import { test, expect, signIn } from "./fixtures";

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

  test("Classic Career access remains independent", async ({ page, db, e2eUser }) => {
    await db.user.update({ where: { id: e2eUser.id }, data: { emailVerified: new Date() } });
    await db.entitlement.create({ data: { userId: e2eUser.id, plan: "career" } });
    await signIn(page);
    expect((await page.request.get("/api/occ/versions")).status()).toBe(200);
    const result = await page.request.get("/enter", { headers: { Accept: "application/json" } });
    expect(await result.json()).toEqual({ to: mode === "public" ? "/app" : null });
  });

  test("stale session email cannot authorize V4", async ({ page, db, e2eUser }) => {
    await db.user.update({ where: { id: e2eUser.id }, data: { emailVerified: new Date() } });
    await signIn(page);
    await db.user.update({ where: { id: e2eUser.id }, data: { email: "changed-" + e2eUser.email } });
    expect(await (await page.request.get("/enter", { headers: { Accept: "application/json" } })).json()).toEqual({ to: null });
  });
});
