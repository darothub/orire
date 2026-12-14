import { createHash, randomUUID } from "node:crypto";
import { test, expect } from "./fixtures";
import { addSessionCookie } from "./session";
import { compare } from "bcryptjs";

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const password = "River7Maple42";

test("R2.6 real account state consistently gates status and writes", async ({ context, db }) => {
  // Deliberately outside the UUID-scoped synthetic bypass.
  const id = `identity-${randomUUID()}`;
  const user = { id, email: `${id}@orire.test`, name: "Identity regression" };
  await db.user.create({ data: user });
  try {
    await addSessionCookie(context, user);
    const status = () => context.request.get("/api/auth/verify/status").then(r => r.json());
    const write = () => context.request.post("/api/ai/structure", { data: { provider: "openai" } }).then(r => r.json());
    await expect(status()).resolves.toMatchObject({ signedIn: true, verified: false });
    await expect(write()).resolves.toMatchObject({ ok: false, error: { status: 403 } });
    await db.user.update({ where: { id }, data: { emailVerified: new Date() } });
    await expect(status()).resolves.toMatchObject({ signedIn: true, verified: true });
    await db.user.update({ where: { id }, data: { email: `changed-${user.email}` } });
    await expect(status()).resolves.toEqual({ signedIn: false, verified: false });
    await expect(write()).resolves.toMatchObject({ ok: false, error: { status: 401 } });
    await db.user.delete({ where: { id } });
    await expect(status()).resolves.toEqual({ signedIn: false, verified: false });
    await expect(write()).resolves.toMatchObject({ ok: false, error: { status: 401 } });
  } finally {
    await db.user.deleteMany({ where: { id } });
  }
});

test("R2.6 password recovery has one concurrent winner and rejects expired/replayed tokens", async ({ request, db, e2eUser }) => {
  const token = randomUUID();
  await db.passwordResetToken.create({ data: { userId: e2eUser.id, tokenHash: hash(token), expiresAt: new Date(Date.now() + 60_000) } });
  const reset = (raw: string) => request.post("/api/auth/reset", { data: { token: raw, password } });
  const responses = await Promise.all([reset(token), reset(token)]);
  expect(responses.map(r => r.status()).sort()).toEqual([200, 400]);
  const user = await db.user.findUniqueOrThrow({ where: { id: e2eUser.id } });
  expect(await compare(password, user.passwordHash!)).toBe(true);
  expect((await reset(token)).status()).toBe(400);
  const expired = randomUUID();
  await db.passwordResetToken.create({ data: { userId: e2eUser.id, tokenHash: hash(expired), expiresAt: new Date(Date.now() - 1000) } });
  expect((await reset(expired)).status()).toBe(400);
  expect((await reset(randomUUID())).status()).toBe(400);
});

test("R2.6 verification has one concurrent winner and rejects expiry", async ({ request, db, e2eUser }) => {
  const token = randomUUID();
  await db.emailVerificationToken.create({ data: { userId: e2eUser.id, tokenHash: hash(token), expiresAt: new Date(Date.now() + 60_000) } });
  const verify = (raw: string) => request.get(`/api/auth/verify?token=${raw}`, { maxRedirects: 0 });
  const results = await Promise.all([verify(token), verify(token)]);
  const locations = results.map(r => r.headers().location);
  expect(locations.filter(url => url.includes("verified=1"))).toHaveLength(1);
  expect(locations.filter(url => url.includes("verify_error="))).toHaveLength(1);
  expect((await db.user.findUniqueOrThrow({ where: { id: e2eUser.id } })).emailVerified).not.toBeNull();
  await db.user.update({ where: { id: e2eUser.id }, data: { emailVerified: null } });
  const expired = randomUUID();
  await db.emailVerificationToken.create({ data: { userId: e2eUser.id, tokenHash: hash(expired), expiresAt: new Date(Date.now() - 1000) } });
  expect((await verify(expired)).headers().location).toContain("verify_error=");
  expect((await db.user.findUniqueOrThrow({ where: { id: e2eUser.id } })).emailVerified).toBeNull();
});

test("R2.6 concurrent signup preserves one unverified normalized account", async ({ request, db }) => {
  const email = `signup-${randomUUID()}@orire.test`;
  try {
    const signup = () => request.post("/api/auth/signup", { data: { email: ` ${email.toUpperCase()} `, password } });
    const responses = await Promise.all([signup(), signup()]);
    // Delivery may be unavailable in CI; persistence and the duplicate response remain authoritative.
    expect(responses.filter(r => r.status() === 409)).toHaveLength(1);
    expect(responses.filter(r => [200, 502].includes(r.status()))).toHaveLength(1);
    const users = await db.user.findMany({ where: { email } });
    expect(users).toHaveLength(1);
    expect(users[0].emailVerified).toBeNull();
    expect(await compare(password, users[0].passwordHash!)).toBe(true);
    expect(await db.emailVerificationToken.count({ where: { userId: users[0].id } })).toBe(1);
  } finally {
    await db.user.deleteMany({ where: { email } });
  }
});

test("R2.6 magic sign-in exchanges a token once under concurrent requests", async ({ context, db, e2eUser }) => {
  const token = randomUUID();
  await db.magicLinkToken.create({ data: { email: e2eUser.email, tokenHash: hash(token), expiresAt: new Date(Date.now() + 60_000) } });
  const { csrfToken } = await (await context.request.get("/api/auth/csrf")).json();
  const exchange = async () => {
    const response = await context.request.post("/api/auth/callback/magic-link", {
      headers: { "X-Auth-Return-Redirect": "1" },
      form: { token, csrfToken, callbackUrl: "/" },
    });
    expect(response.ok()).toBe(true);
    return new URL((await response.json()).url);
  };
  try {
    const results = await Promise.all([exchange(), exchange()]);
    expect(results.filter(url => !url.searchParams.has("error"))).toHaveLength(1);
    expect(results.filter(url => url.searchParams.get("error") === "CredentialsSignin")).toHaveLength(1);
    expect(await db.magicLinkToken.count({ where: { tokenHash: hash(token) } })).toBe(0);
    expect((await db.user.findUniqueOrThrow({ where: { id: e2eUser.id } })).emailVerified).not.toBeNull();
  } finally {
    await db.magicLinkToken.deleteMany({ where: { email: e2eUser.email } });
  }
});


test("R2.6 password reset revokes old JWTs in independent browser sessions", async ({ context, browser, db, request }) => {
  const id = `identity-revocation-${randomUUID()}`;
  const user = { id, email: `${id}@orire.test`, name: "Session revocation regression" };
  const second = await browser.newContext({ baseURL: "http://localhost:3100" });
  await db.user.create({ data: { ...user, emailVerified: new Date() } });
  const token = randomUUID();
  try {
    await addSessionCookie(context, user);
    await addSessionCookie(second, user);
    const status = async (ctx: typeof context) => (await ctx.request.get("/api/auth/verify/status")).json();
    await expect(status(context)).resolves.toMatchObject({ signedIn: true, verified: true });
    await expect(status(second)).resolves.toMatchObject({ signedIn: true, verified: true });
    await db.passwordResetToken.create({ data: { userId: id, tokenHash: hash(token), expiresAt: new Date(Date.now() + 60000) } });
    expect((await request.post("/api/auth/reset", { data: { token, password } })).status()).toBe(200);
    expect((await db.user.findUniqueOrThrow({ where: { id } })).sessionVersion).toBe(1);
    await expect(status(context)).resolves.toEqual({ signedIn: false, verified: false });
    await expect(status(second)).resolves.toEqual({ signedIn: false, verified: false });
    const { csrfToken } = await (await context.request.get("/api/auth/csrf")).json();
    const signIn = await context.request.post("/api/auth/callback/credentials", {
      headers: { "X-Auth-Return-Redirect": "1" },
      form: { email: user.email, password, csrfToken, callbackUrl: "/" },
    });
    expect(signIn.ok()).toBe(true);
    expect(new URL((await signIn.json()).url).searchParams.has("error")).toBe(false);
    await expect(status(context)).resolves.toMatchObject({ signedIn: true, verified: true });
    await expect(status(second)).resolves.toEqual({ signedIn: false, verified: false });
  } finally {
    await second.close();
    await db.user.deleteMany({ where: { id } });
  }
});
