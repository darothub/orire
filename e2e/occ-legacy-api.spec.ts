import { test, expect, signIn } from "./fixtures";

test("historical profile and advice require canonical verified identity, not a paid plan", async ({ page, db, e2eUser }) => {
  for (const path of ["/api/occ/profile", "/api/occ/runs"]) expect((await page.request.get(path)).status()).toBe(403);
  await signIn(page);
  for (const path of ["/api/occ/profile", "/api/occ/runs"]) expect((await page.request.get(path)).status()).toBe(403);
  await db.user.update({ where: { id: e2eUser.id }, data: { emailVerified: new Date() } });
  for (const path of ["/api/occ/profile", "/api/occ/runs"]) expect((await page.request.get(path)).status()).toBe(200);
  await db.user.update({ where: { id: e2eUser.id }, data: { email: "changed-" + e2eUser.email } });
  for (const path of ["/api/occ/profile", "/api/occ/runs"]) expect((await page.request.get(path)).status()).toBe(403);
});

test("obsolete standalone AI endpoints no longer exist", async ({ page }) => {
  expect((await page.request.get("/api/occ/access")).status()).toBe(404);
  for (const path of ["/api/occ/coach", "/api/occ/general-review"]) expect((await page.request.post(path, { data: {} })).status()).toBe(404);
  expect((await page.request.patch("/api/occ/runs/retired/decision", { data: {} })).status()).toBe(404);
});
