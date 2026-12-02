import { test, expect, signIn } from "./fixtures";
import { addSessionCookie } from "./session";

test.describe("Legacy OCC API authorization until R2.5.4", () => {
  test.skip(process.env.ORIRE_OCC_ENABLED !== "true", "Requires legacy AI switch");
  test("anonymous callers cannot read historical profile or runs", async ({ page }) => {
    for (const path of ["/api/occ/profile", "/api/occ/runs"]) expect((await page.request.get(path)).status()).toBe(403);
  });
  for (const plan of ["free", "pro"] as const) {
    test(`${plan} cannot inherit legacy Career access`, async ({ page, db, e2eUser }) => {
      await db.entitlement.create({ data: { userId: e2eUser.id, plan } });
      await signIn(page);
      expect((await (await page.request.get("/api/occ/access")).json()).permitted).toBe(false);
      for (const path of ["/api/occ/profile", "/api/occ/runs"]) expect((await page.request.get(path)).status()).toBe(403);
    });
  }
  test("canonical allowlisted Career identity retains historical API access; stale identity is denied", async ({ page, db, e2eUser }) => {
    const email = "occ-beta-ci@orire.test";
    test.skip(process.env.ORIRE_OCC_BETA_EMAILS !== email, "Requires synthetic legacy allowlist");
    await db.entitlement.create({ data: { userId: e2eUser.id, plan: "career" } });
    await db.user.update({ where: { id: e2eUser.id }, data: { email } });
    await addSessionCookie(page.context(), { ...e2eUser, email });
    expect((await (await page.request.get("/api/occ/access")).json()).permitted).toBe(true);
    for (const path of ["/api/occ/profile", "/api/occ/runs"]) expect((await page.request.get(path)).status()).toBe(200);
    await db.user.update({ where: { id: e2eUser.id }, data: { email: e2eUser.email } });
    expect((await (await page.request.get("/api/occ/access")).json()).permitted).toBe(false);
    for (const path of ["/api/occ/profile", "/api/occ/runs"]) expect((await page.request.get(path)).status()).toBe(403);
  });
});
