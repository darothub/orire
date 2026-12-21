import { test, expect, signIn } from "./fixtures";

const url = "/api/account/career-data";
const review = { kind: "review", summary: "Saved synthetic review", recommendations: [], nextSteps: [], disclaimer: "Not independently verified" };

test("verified Free owner manages historical records through the API while the page stays hidden", async ({ page, db, e2eUser }, testInfo) => {
  const other = await db.user.create({ data: { name: "Other history owner" } });
  try {
    const chat = await db.occConversation.create({ data: { userId: e2eUser.id, title: "Historical conversation", messages: { create: { sequence: 0, sender: "OCC", text: "Saved historical response" } }, coachingSnapshots: { create: { messageSequence: 0, kind: "review", payload: review } } }, include: { coachingSnapshots: true } });
    const foreign = await db.occConversation.create({ data: { userId: other.id, title: "Foreign private history", coachingSnapshots: { create: { messageSequence: 0, kind: "review", payload: review } } }, include: { coachingSnapshots: true } });
    await db.occCareerProfile.create({ data: { userId: e2eUser.id, targetRole: "Teacher" } });
    await db.occAdviceRun.create({ data: { userId: e2eUser.id, summary: "Historical advice", recommendations: [], nextSteps: [] } });
    await db.occApplication.create({ data: { userId: e2eUser.id, company: "Example employer" } });
    const job = await db.workspaceJob.create({ data: { userId: e2eUser.id, description: "Historical workspace job with sufficient detail." } });
    const foreignJob = await db.workspaceJob.create({ data: { userId: other.id, description: "Other private job description, not this account." } });
    expect((await page.request.get(url)).status()).toBe(403);
    await signIn(page);
    expect((await page.request.get(url)).status()).toBe(403);
    await db.user.update({ where: { id: e2eUser.id }, data: { emailVerified: new Date(), factLedger: { example: "User supplied fact" } } });
    const response = await page.request.get(url);
    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toContain("no-store");
    expect(await response.json()).toMatchObject({ profile: { targetRole: "Teacher" }, conversations: [{ id: chat.id }], advice: [{ summary: "Historical advice" }], applications: [{ company: "Example employer" }] });
    expect((await page.request.delete(url + "?kind=workspace-job&id=" + foreignJob.id)).status()).toBe(404);
    expect((await page.request.delete(url + "?kind=conversation&id=" + foreign.id)).status()).toBe(404);
    expect((await page.request.delete(url + "?kind=snapshot&id=" + foreign.coachingSnapshots[0].id)).status()).toBe(404);
    const page404 = await page.goto("/account/career-data");
    expect(page404?.status()).toBe(404);
    const consent = page.getByRole("dialog", { name: "Cookie consent" });
    if (await consent.isVisible()) await consent.getByRole("button", { name: "Decline", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Career Data & Privacy" })).toHaveCount(0);
    await testInfo.attach("career-data-hidden", { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
    const exported = await (await page.request.get(url)).json();
    expect(exported.conversations[0].coachingSnapshots).toHaveLength(1);
    expect(exported.workspaceJob).toMatchObject({ id: job.id, description: job.description });
    expect(JSON.stringify(exported)).not.toContain("Foreign private history");
    expect((await page.request.delete(url + "?kind=workspace-job&id=" + job.id)).status()).toBe(200);
    expect(await db.workspaceJob.findUnique({ where: { id: job.id } })).toBeNull();
    expect(await db.workspaceJob.findUnique({ where: { id: foreignJob.id } })).not.toBeNull();
    expect((await page.request.delete(url + "?kind=snapshot&id=" + chat.coachingSnapshots[0].id)).status()).toBe(200);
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
  const detail = await page.request.get("/api/occ/conversations/" + chat.id);
  expect(detail.status()).toBe(200);
  const data = { id: chat.id, expectedUpdatedAt: (await detail.json()).conversation.updatedAt, title: "Saved", primaryAgent: "review", usedAgents: ["review"], turns: [{ role: "OCC", text: "Original review" }, { role: "you", text: "Follow-up question" }] };
  const appended = await page.request.post("/api/occ/conversations", { data });
  expect(appended.status()).toBe(200);
  data.expectedUpdatedAt = (await appended.json()).updatedAt;
  expect(await db.occCoachingSnapshot.findUnique({ where: { id: chat.coachingSnapshots[0].id } })).toEqual(chat.coachingSnapshots[0]);
  expect(await db.occMessage.findUnique({ where: { id: chat.messages[0].id } })).toEqual(chat.messages[0]);
  const repeated = await page.request.post("/api/occ/conversations", { data });
  expect(repeated.status()).toBe(200);
  data.expectedUpdatedAt = (await repeated.json()).updatedAt;
  const conflicting = await page.request.post("/api/occ/conversations", { data: { ...data, turns: [{ role: "OCC", text: "Different review" }] } });
  expect(conflicting.status()).toBe(409);
  expect((await conflicting.json()).error).toContain("saved coaching results");
  expect(await db.occMessage.count({ where: { conversationId: chat.id } })).toBe(2);
  expect(await db.occCoachingSnapshot.count({ where: { conversationId: chat.id } })).toBe(1);
});
