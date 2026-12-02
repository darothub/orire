import { test, expect, signIn } from "./fixtures";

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
      const count = plan === "free" ? 5 : 30;
      await db.usageCounter.create({ data: { userId: e2eUser.id, metric: "chat", period, count } });
      await signIn(page);
      const response = await page.request.post("/api/occ/chat", { data: { message: "How can I prepare for my next interview?" } });
      expect(response.status()).toBe(402);
      expect((await response.json()).code).toBe("no-runs");
      expect((await db.usageCounter.findUnique({ where: { userId_metric_period: { userId: e2eUser.id, metric: "chat", period } } }))?.count).toBe(count);
    });
  }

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
