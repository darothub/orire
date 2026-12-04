import { test, expect, signIn } from "./fixtures";

const url = "/api/account/career-data";
const review = { kind: "review", summary: "Saved synthetic review", recommendations: [], nextSteps: [], disclaimer: "Not independently verified" };

test("verified Free owner manages historical records without AI or rollout eligibility", async ({ page, db, e2eUser }, testInfo) => {
  const other = await db.user.create({ data: { name: "Other history owner" } });
  try {
    const chat = await db.occConversation.create({ data: { userId: e2eUser.id, title: "Historical conversation", messages: { create: { sequence: 0, sender: "OCC", text: "Saved historical response" } }, coachingSnapshots: { create: { messageSequence: 0, kind: "review", payload: review } } }, include: { coachingSnapshots: true } });
    const foreign = await db.occConversation.create({ data: { userId: other.id, title: "Foreign private history", coachingSnapshots: { create: { messageSequence: 0, kind: "review", payload: review } } }, include: { coachingSnapshots: true } });
    await db.occCareerProfile.create({ data: { userId: e2eUser.id, targetRole: "Teacher" } });
    await db.occAdviceRun.create({ data: { userId: e2eUser.id, summary: "Historical advice", recommendations: [], nextSteps: [] } });
    await db.occApplication.create({ data: { userId: e2eUser.id, company: "Example employer" } });
    expect((await page.request.get(url)).status()).toBe(403);
    await signIn(page);
    expect((await page.request.get(url)).status()).toBe(403);
    await db.user.update({ where: { id: e2eUser.id }, data: { emailVerified: new Date(), factLedger: { example: "User supplied fact" } } });
    const response = await page.request.get(url);
    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toContain("no-store");
    expect(await response.json()).toMatchObject({ profile: { targetRole: "Teacher" }, conversations: [{ id: chat.id }], advice: [{ summary: "Historical advice" }], applications: [{ company: "Example employer" }] });
    expect((await page.request.delete(url + "?kind=conversation&id=" + foreign.id)).status()).toBe(404);
    expect((await page.request.delete(url + "?kind=snapshot&id=" + foreign.coachingSnapshots[0].id)).status()).toBe(404);
    await page.goto("/account/career-data");
    await expect(page.getByRole("heading", { name: "Career Data & Privacy" })).toBeVisible();
    await expect(page.getByText("Historical conversation", { exact: true })).toBeVisible();
    const consent = page.getByRole("dialog", { name: "Cookie consent" });
    if (await consent.isVisible()) await consent.getByRole("button", { name: "Decline", exact: true }).click();
    await testInfo.attach("career-data-desktop", { body: await page.screenshot({ animations: "disabled", fullPage: true }), contentType: "image/png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await testInfo.attach("career-data-mobile", { body: await page.screenshot({ animations: "disabled", fullPage: true }), contentType: "image/png" });
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export my data" }).click();
    const file = await download;
    const stream = await file.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
    const exported = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    expect(exported.account.factLedger).toEqual({ example: "User supplied fact" });
    expect(exported.careerData.conversations[0].coachingSnapshots).toHaveLength(1);
    expect(JSON.stringify(exported)).not.toContain("Foreign private history");
    expect(exported.account.passwordHash).toBeUndefined();
    await page.getByRole("button", { name: "Delete coaching snapshot", exact: true }).click();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    expect(await db.occCoachingSnapshot.count({ where: { conversationId: chat.id } })).toBe(1);
    await page.getByRole("button", { name: "Delete coaching snapshot", exact: true }).click();
    await page.getByRole("button", { name: "Delete permanently" }).click();
    await expect(page.getByText("Selected data deleted.")).toBeVisible();
    await expect.poll(() => db.occCoachingSnapshot.count({ where: { conversationId: chat.id } })).toBe(0);
    expect(await db.occMessage.count({ where: { conversationId: chat.id } })).toBe(1);
    expect(await db.occCoachingSnapshot.count({ where: { conversationId: foreign.id } })).toBe(1);
    expect(await db.usageCounter.count({ where: { userId: e2eUser.id } })).toBe(0);
    await db.user.update({ where: { id: e2eUser.id }, data: { email: "changed-" + e2eUser.email } });
    expect((await page.request.get(url)).status()).toBe(403);
    expect((await page.request.delete(url + "?kind=profile")).status()).toBe(403);
  } finally { await db.user.delete({ where: { id: other.id } }); }
});

test("consented snapshots survive exact append and block conflicting transcript rewrite", async ({ page, db, e2eUser }) => {
  test.skip(process.env.ORIRE_V4_ROLLOUT_MODE !== "public" || process.env.ORIRE_OCC_ENABLED !== "true", "Requires public V4 AI tier");
  await db.user.update({ where: { id: e2eUser.id }, data: { emailVerified: new Date() } });
  await db.entitlement.create({ data: { userId: e2eUser.id, plan: "career" } });
  const chat = await db.occConversation.create({ data: { userId: e2eUser.id, title: "Saved", messages: { create: { sequence: 0, sender: "OCC", text: "Original review" } }, coachingSnapshots: { create: { messageSequence: 0, kind: "review", payload: review } } }, include: { messages: true, coachingSnapshots: true } });
  await signIn(page);
  const data = { id: chat.id, title: "Saved", primaryAgent: "review", usedAgents: ["review"], turns: [{ role: "OCC", text: "Original review" }, { role: "you", text: "Follow-up question" }] };
  expect((await page.request.post("/api/occ/conversations", { data })).status()).toBe(200);
  expect(await db.occCoachingSnapshot.findUnique({ where: { id: chat.coachingSnapshots[0].id } })).toEqual(chat.coachingSnapshots[0]);
  expect(await db.occMessage.findUnique({ where: { id: chat.messages[0].id } })).toEqual(chat.messages[0]);
  expect((await page.request.post("/api/occ/conversations", { data })).status()).toBe(200);
  expect((await page.request.post("/api/occ/conversations", { data: { ...data, turns: [{ role: "OCC", text: "Different review" }] } })).status()).toBe(409);
  expect(await db.occMessage.count({ where: { conversationId: chat.id } })).toBe(2);
  expect(await db.occCoachingSnapshot.count({ where: { conversationId: chat.id } })).toBe(1);
});
