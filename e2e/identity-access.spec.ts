import { test, expect, signIn } from "./fixtures";

test("verification status denies stale and deleted accounts without exposing replacement email", async ({ page, db, e2eUser }) => {
  const url = "/api/auth/verify/status";
  expect(await (await page.request.get(url)).json()).toEqual({ signedIn: false, verified: false });
  await signIn(page);
  const current = await page.request.get(url);
  expect(current.status()).toBe(200);
  expect(current.headers()["cache-control"]).toContain("no-store");
  expect(await current.json()).toMatchObject({ signedIn: true, email: e2eUser.email });
  await db.user.update({ where: { id: e2eUser.id }, data: { email: "changed-" + e2eUser.email, emailVerified: new Date() } });
  expect(await (await page.request.get(url)).json()).toEqual({ signedIn: false, verified: false });
  await db.user.delete({ where: { id: e2eUser.id } });
  expect(await (await page.request.get(url)).json()).toEqual({ signedIn: false, verified: false });
});
