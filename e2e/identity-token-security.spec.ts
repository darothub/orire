import { createHash } from "node:crypto";
import { test, expect } from "./fixtures";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");

test("concurrent password reset claims the token exactly once", async ({ page, db, e2eUser }) => {
  const token = "reset-" + e2eUser.id;
  await db.passwordResetToken.create({ data: { userId: e2eUser.id, tokenHash: hash(token), expiresAt: new Date(Date.now() + 60_000) } });
  const responses = await Promise.all([
    page.request.post("/api/auth/reset", { data: { token, password: "Synthetic-Password-123!" } }),
    page.request.post("/api/auth/reset", { data: { token, password: "Synthetic-Password-456!" } }),
  ]);
  expect(responses.map(response => response.status()).sort()).toEqual([200, 400]);
  expect(await db.passwordResetToken.count({ where: { userId: e2eUser.id } })).toBe(0);
  expect((await db.user.findUniqueOrThrow({ where: { id: e2eUser.id } })).passwordHash).toBeTruthy();
  expect((await page.request.post("/api/auth/reset", { data: { token, password: "Synthetic-Password-789!" } })).status()).toBe(400);
});

test("expired password reset does not change the account", async ({ page, db, e2eUser }) => {
  const token = "expired-" + e2eUser.id;
  await db.passwordResetToken.create({ data: { userId: e2eUser.id, tokenHash: hash(token), expiresAt: new Date(Date.now() - 60_000) } });
  const before = await db.user.findUniqueOrThrow({ where: { id: e2eUser.id } });
  expect((await page.request.post("/api/auth/reset", { data: { token, password: "Synthetic-Password-123!" } })).status()).toBe(400);
  expect((await db.user.findUniqueOrThrow({ where: { id: e2eUser.id } })).passwordHash).toBe(before.passwordHash);
});
