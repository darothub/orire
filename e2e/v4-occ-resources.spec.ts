import { test, expect, signIn } from "./fixtures";
import { sampleCV } from "../src/lib/cv/sample";

/** API regression on the V4 path, independent of the legacy OCC allowlist.
 * No provider requests: only authorization, validation and disposable DB operations.
 */
test.describe("V4 retained OCC resource security", () => {
  test.skip(process.env.ORIRE_V4_ENABLED !== "true" || process.env.ORIRE_V4_ROLLOUT_MODE !== "public" || process.env.ORIRE_OCC_ENABLED !== "true", "Run on the isolated public V4 regression server");

  test.beforeEach(async ({ page, db, e2eUser }) => {
    await db.user.update({ where: { id: e2eUser.id }, data: { emailVerified: new Date() } });
    await db.entitlement.create({ data: { userId: e2eUser.id, plan: "career" } });
    await signIn(page);
  });

  test("OCC transcript API rejects another Career user's conversation", async ({ page, db }) => {
    const other = await db.user.create({ data: { name: "Isolated other user" } });
    try {
      const conversation = await db.occConversation.create({
        data: { userId: other.id, title: "Private notes", messages: { create: { sequence: 0, sender: "you", text: "Confidential test" } } },
      });
        expect((await page.request.get("/api/occ/conversations/" + conversation.id)).status()).toBe(404);
      expect((await page.request.delete("/api/occ/conversations/" + conversation.id)).status()).toBe(404);
      const attack = await page.request.post("/api/occ/conversations", { data: {
        id: conversation.id, title: "Overwrite", primaryAgent: "review",
        usedAgents: ["review"], turns: [{ role: "you", text: "Overwrite attempted" }],
      } });
      expect(attack.status()).toBe(404);
      const unchanged = await db.occMessage.findFirst({ where: { conversationId: conversation.id } });
      expect(unchanged?.text).toBe("Confidential test");
    } finally {
      await db.user.delete({ where: { id: other.id } });
    }
  });

  test("a stale account-bound first save and AI request cannot write or spend in this account", async ({ page, db, e2eUser }) => {
    const headers = { "X-Orire-Actor": "previous-account" };
    const url = "/api/occ/conversations";
    const payload = { title: "Previous user's private conversation", primaryAgent: "review", usedAgents: ["review"],
      turns: [{ role: "you", text: "This must not enter the current account" }] };
    expect((await page.request.post(url, { data: payload, headers })).status()).toBe(403);
    expect((await page.request.get(url, { headers })).status()).toBe(403);
    expect((await page.request.get("/api/v4/cv-resources", { headers })).status()).toBe(403);
    expect((await page.request.get("/api/v4/workspace-job", { headers })).status()).toBe(403);
    expect((await page.request.delete(url + "?createKey=b41bcb82-bd82-43d4-87c2-603a6c4f2d31", { headers })).status()).toBe(403);
    expect((await page.request.post("/api/occ/chat", { data: { message: "Help me prepare" }, headers })).status()).toBe(403);
    expect((await page.request.post("/api/occ/interview", { data: {}, headers })).status()).toBe(403);
    expect((await page.request.post("/api/ai/simulate", { data: { jobDescription: "Engineer responsible for payment services" }, headers })).status()).toBe(403);
    expect(await db.occConversation.count({ where: { userId: e2eUser.id } })).toBe(0);
    expect(await db.usageCounter.count({ where: { userId: e2eUser.id } })).toBe(0);
    expect((await page.request.post(url, { data: payload, headers: { "X-Orire-Actor": e2eUser.id } })).status()).toBe(201);
  });

  test("stale or deleted conversation writes cannot overwrite current history", async ({ page, db, e2eUser }) => {
    const url = "/api/occ/conversations";
    const payload = { title: "Concurrency fixture", primaryAgent: "review", usedAgents: ["review"],
      turns: [{ role: "you", text: "Initial private message" }] };
    const created = await page.request.post(url, { data: payload });
    expect(created.status()).toBe(201);
    const { id, updatedAt } = await created.json();
    const detail = await page.request.get(url + "/" + id);
    expect((await detail.json()).conversation.updatedAt).toBe(updatedAt);
    const newer = { ...payload, id, expectedUpdatedAt: updatedAt,
      turns: [...payload.turns, { role: "OCC", text: "Newer reply" }] };
    const saved = await page.request.post(url, { data: newer });
    expect(saved.status()).toBe(200);
    const nextVersion = (await saved.json()).updatedAt;
    expect(nextVersion).not.toBe(updatedAt);
    const stale = await page.request.post(url, { data: { ...payload, id, expectedUpdatedAt: updatedAt } });
    expect(stale.status()).toBe(409);
    expect((await stale.json()).code).toBe("version-conflict");
    expect((await page.request.post(url, { data: { ...payload, id } })).status()).toBe(409);
    expect((await db.occMessage.findMany({ where: { conversationId: id }, orderBy: { sequence: "asc" } })).map(m => m.text)).toEqual(["Initial private message", "Newer reply"]);
    expect((await page.request.delete(url + "/" + id)).status()).toBe(200);
    expect((await page.request.post(url, { data: { ...newer, expectedUpdatedAt: nextVersion } })).status()).toBe(404);
    expect(await db.occConversation.count({ where: { id, userId: e2eUser.id } })).toBe(0);
  });

  test("first save replay is idempotent and cannot resurrect deleted history", async ({ page, db, e2eUser }) => {
    const url = "/api/occ/conversations";
    const createKey = "b41bcb82-bd82-43d4-87c2-603a6c4f2d31";
    const payload = { createKey, title: "First save", primaryAgent: "review", usedAgents: ["review"], turns: [{ role: "you", text: "Private first turn" }] };
    const first = await page.request.post(url, { data: payload });
    expect(first.status()).toBe(201);
    const { id, updatedAt } = await first.json();
    const replay = await page.request.post(url, { data: payload });
    expect(replay.status()).toBe(200);
    expect(await replay.json()).toMatchObject({ id, updatedAt });
    expect(await db.occConversation.count({ where: { userId: e2eUser.id } })).toBe(1);
    expect((await page.request.post(url, { data: { ...payload, turns: [{ role: "you", text: "Different content" }] } })).status()).toBe(409);
    expect((await page.request.delete("/api/account/career-data?kind=conversation&id=" + id)).status()).toBe(200);
    expect((await page.request.post(url, { data: payload })).status()).toBe(404);
    expect(await db.occConversation.count({ where: { userId: e2eUser.id } })).toBe(0);
    const cancelledKey = "d65aaac9-0b32-4cf2-a3d2-6d80dabfa220";
    expect((await page.request.delete(url + "?createKey=" + cancelledKey)).status()).toBe(200);
    expect((await page.request.post(url, { data: { ...payload, createKey: cancelledKey } })).status()).toBe(404);
    const lostKey = "d65aaac9-0b32-4cf2-a3d2-6d80dabfa221";
    expect((await page.request.post(url, { data: { ...payload, createKey: lostKey } })).status()).toBe(201);
    expect((await page.request.delete(url + "?createKey=" + lostKey)).status()).toBe(200);
    expect((await page.request.post(url, { data: { ...payload, createKey: lostKey } })).status()).toBe(404);
    expect(await db.occConversation.count({ where: { userId: e2eUser.id } })).toBe(0);
  });

  test("P6B requires independent snapshot consent, enforces conversation ownership and supports independent deletion", async ({ page, db, e2eUser }) => {

    const privateReview = {
      kind: "review", summary: "Synthetic grounded review.",
      recommendations: [{ requirement: "Java payments", assessment: "supported",
        cvEvidence: "Built secure Java services", suggestion: "Use only what is true.",
        sampleWording: null, question: null }],
      nextSteps: ["Check the evidence."], disclaimer: "Claims were not independently verified.",
    };
    const conversation = await db.occConversation.create({ data: {
      userId: e2eUser.id, title: "Sensitive coaching history",
      messages: { create: [
        { sequence: 0, sender: "you", text: "Review my real experience." },
        { sequence: 1, sender: "OCC", text: "I reviewed the supplied CV against the role. Here are the findings." },
      ] },
    } });
    const url = "/api/occ/conversations/" + conversation.id + "/snapshots";
    const nonConsented = await page.request.post(url, { data: { consent: false, snapshots: [{ messageSequence: 1, payload: privateReview }] } });
    expect(nonConsented.status()).toBe(400);
    const sneaky = await page.request.post(url, { data: { consent: true, snapshots: [{
      messageSequence: 1, payload: { ...privateReview, cv: "Complete private CV" },
    }] } });
    expect(sneaky.status()).toBe(400);
    expect(await db.occCoachingSnapshot.count({ where: { conversationId: conversation.id } })).toBe(0);
    const saved = await page.request.post(url, { data: {
      consent: true, snapshots: [{ messageSequence: 1, payload: privateReview }],
    } });
    expect(saved.status()).toBe(200);
    expect((await saved.json()).saved).toBe(1);
    const restored = await page.request.get("/api/occ/conversations/" + conversation.id);
    expect(restored.status()).toBe(200);
    const result = await restored.json();
    expect(result.conversation.coachingSnapshots[0].payload).toEqual(privateReview);
    expect(JSON.stringify(result)).not.toContain("Complete private CV");

    const other = await db.user.create({ data: { name: "Isolated snapshot owner" } });
    try {
      const foreignConversation = await db.occConversation.create({ data: {
        userId: other.id, title: "Other person's coaching",
        messages: { create: { sequence: 0, sender: "OCC", text: "I reviewed the supplied CV against the role." } },
      } });
      expect((await page.request.post("/api/occ/conversations/" + foreignConversation.id + "/snapshots", {
        data: { consent: true, snapshots: [{ messageSequence: 0, payload: privateReview }] },
      })).status()).toBe(404);
      expect((await page.request.delete("/api/occ/conversations/" + foreignConversation.id + "/snapshots")).status()).toBe(404);
    } finally { await db.user.delete({ where: { id: other.id } }); }
    const del = await page.request.delete(url);
    expect(del.status()).toBe(200);
    expect(await db.occCoachingSnapshot.count({ where: { conversationId: conversation.id } })).toBe(0);
    expect(await db.occMessage.count({ where: { conversationId: conversation.id } })).toBe(2);
  });

  test("an approved revision creates a private inactive copy and can be undone", async ({ page, db, e2eUser }) => {
    const data = JSON.parse(JSON.stringify(sampleCV));
    const source = await db.document.create({ data: { userId: e2eUser.id, title: "Original", template: "aurora", data } });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: source.id } });
    const replacement = sampleCV.basics.summary + " Additional user-approved detail.";
    const created = await page.request.post("/api/occ/versions", { data: {
      sourceId: source.id, expectedUpdatedAt: source.updatedAt.toISOString(),
      field: { kind: "summary" }, expectedText: sampleCV.basics.summary, replacement,
    } });
    expect(created.status()).toBe(201);
    const { id, undoId } = await created.json();
    const copy = await db.document.findUniqueOrThrow({ where: { id } });
    expect(copy).toMatchObject({ userId: e2eUser.id, template: "aurora", shareToken: null,
      data: { ...data, basics: { ...data.basics, summary: replacement } } });
    expect(await db.document.findUnique({ where: { id: source.id } })).toEqual(source);
    expect((await db.user.findUniqueOrThrow({ where: { id: e2eUser.id } })).activeDocumentId).toBe(source.id);
    expect((await page.request.delete(`/api/occ/versions/${undoId}`)).status()).toBe(200);
    expect(await db.document.findUnique({ where: { id } })).toBeNull();
    expect(await db.document.findUnique({ where: { id: source.id } })).toEqual(source);
  });

  test("rejected revision leaves a legacy working pointer untouched", async ({ page, db, e2eUser }) => {
    const source = await db.document.create({ data: {
      userId: e2eUser.id, title: "Original", template: "aurora", data: JSON.parse(JSON.stringify(sampleCV)),
    } });
    const result = await page.request.post("/api/occ/versions", { data: {
      sourceId: source.id, expectedUpdatedAt: source.updatedAt.toISOString(),
      field: { kind: "summary" }, expectedText: "Different summary",
      replacement: "A different draft that must not be saved.",
    } });
    expect(result.status()).toBe(409);
    expect((await db.user.findUniqueOrThrow({ where: { id: e2eUser.id } })).activeDocumentId).toBeNull();
    expect(await db.occCvVersion.count({ where: { userId: e2eUser.id } })).toBe(0);
    expect(await db.document.findMany({ where: { userId: e2eUser.id } })).toEqual([source]);
  });

  test("undo leaves a revision selected through legacy fallback untouched", async ({ page, db, e2eUser }) => {
    const source = await db.document.create({ data: {
      userId: e2eUser.id, title: "Original", template: "aurora",
      data: JSON.parse(JSON.stringify(sampleCV)), updatedAt: new Date("2026-01-01T00:00:00Z"),
    } });
    const response = await page.request.post("/api/occ/versions", { data: {
      sourceId: source.id, expectedUpdatedAt: source.updatedAt.toISOString(),
      field: { kind: "summary" }, expectedText: sampleCV.basics.summary,
      replacement: "A confirmed CV excerpt for this test.",
    } });
    expect(response.status()).toBe(201);
    const { id, undoId } = await response.json();
    expect((await db.user.findUniqueOrThrow({ where: { id: e2eUser.id } })).activeDocumentId).toBe(source.id);
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: null } });
    expect((await page.request.delete(`/api/occ/versions/${undoId}`)).status()).toBe(409);
    expect(await db.document.findUnique({ where: { id } })).not.toBeNull();
    expect(await db.occCvVersion.findUnique({ where: { id: undoId } })).not.toBeNull();
  });

  test("another user's document cannot be versioned", async ({ page, db, e2eUser }) => {

    const other = await db.user.create({ data: { name: "Separate owner" } });
    try {
      const doc = await db.document.create({ data: {
        userId: other.id, title: "Other CV", data: JSON.parse(JSON.stringify(sampleCV)),
      } });
        const res = await page.request.post("/api/occ/versions", { data: {
        sourceId: doc.id, expectedUpdatedAt: doc.updatedAt.toISOString(),
        field: { kind: "summary" }, expectedText: sampleCV.basics.summary,
        replacement: "Changed summary text without account access.",
      } });
      expect(res.status()).toBe(404);
      expect(await db.document.count({ where: { userId: e2eUser.id } })).toBe(0);
    } finally { await db.user.delete({ where: { id: other.id } }); }
  });

  test("changed source CV cannot be used to create an outdated revision", async ({ page, db, e2eUser }) => {

    const doc = await db.document.create({
      data: { userId: e2eUser.id, title: "Snapshot", data: JSON.parse(JSON.stringify(sampleCV)) },
    });
    const snapshotTime = doc.updatedAt.toISOString();
    await db.document.update({ where: { id: doc.id }, data: { title: "Edited after snapshot", updatedAt: new Date(doc.updatedAt.getTime() + 1000) } });
    const res = await page.request.post("/api/occ/versions", { data: {
      sourceId: doc.id, expectedUpdatedAt: snapshotTime,
      field: { kind: "summary" }, expectedText: sampleCV.basics.summary,
      replacement: "Updated and clarified professional summary.",
    } });
    expect(res.status()).toBe(409);
    expect(await db.document.count({ where: { userId: e2eUser.id } })).toBe(1);
  });

  test("undo refuses to remove an OCC version after it becomes active", async ({ page, db, e2eUser }) => {

    const source = await db.document.create({
      data: { userId: e2eUser.id, title: "Original", data: JSON.parse(JSON.stringify(sampleCV)) },
    });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: source.id } });
    const create = await page.request.post("/api/occ/versions", { data: {
      sourceId: source.id, expectedUpdatedAt: source.updatedAt.toISOString(),
      field: { kind: "summary" }, expectedText: sampleCV.basics.summary,
      replacement: sampleCV.basics.summary + " Confirmed wording updated by the user.",
    } });
    expect(create.status()).toBe(201);
    const { id, undoId } = await create.json();
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: id } });
    expect((await page.request.delete(`/api/occ/versions/${undoId}`)).status()).toBe(409);
    expect(await db.document.findUnique({ where: { id } })).not.toBeNull();
    expect(await db.document.findUnique({ where: { id: source.id } })).not.toBeNull();
  });

  test("undo refuses a version that was edited after creation", async ({ page, db, e2eUser }) => {

    const source = await db.document.create({
      data: { userId: e2eUser.id, title: "Original", data: JSON.parse(JSON.stringify(sampleCV)) },
    });
    await db.user.update({ where: { id: e2eUser.id }, data: { activeDocumentId: source.id } });
    const create = await page.request.post("/api/occ/versions", { data: {
      sourceId: source.id, expectedUpdatedAt: source.updatedAt.toISOString(),
      field: { kind: "summary" }, expectedText: sampleCV.basics.summary,
      replacement: sampleCV.basics.summary + " User-approved change.",
    } });
    expect(create.status()).toBe(201);
    const { id, undoId } = await create.json();
    await db.document.update({ where: { id }, data: { title: "Edited after OCC saved", updatedAt: new Date((await db.document.findUniqueOrThrow({ where: { id } })).updatedAt.getTime() + 1000) } });
    expect((await page.request.delete(`/api/occ/versions/${undoId}`)).status()).toBe(409);
    expect(await db.document.findUnique({ where: { id } })).not.toBeNull();
  });

  test("application list and mutations never reach another user's record", async ({ page, db, e2eUser }) => {
    const other = await db.user.create({ data: { name: "Separate application owner" } });
    try {
      const foreign = await db.occApplication.create({ data: { userId: other.id, company: "Private employer", role: "Private role", status: "saved" } });
      const mine = await page.request.post("/api/occ/applications", { data: { company: "Synthetic employer", role: "Engineer", status: "saved" } });
      expect(mine.status()).toBe(201);
      const ownId = (await mine.json()).application.id;
      const list = await page.request.get("/api/occ/applications");
      expect(list.status()).toBe(200);
      expect((await list.json()).applications.map((a: { id: string }) => a.id)).toEqual([ownId]);
      expect((await page.request.patch("/api/occ/applications/" + foreign.id, { data: { company: "Unauthorized change" } })).status()).toBe(404);
      expect((await page.request.delete("/api/occ/applications/" + foreign.id)).status()).toBe(404);
      expect((await db.occApplication.findUnique({ where: { id: foreign.id } }))?.company).toBe("Private employer");
      expect(await db.occApplication.count({ where: { userId: e2eUser.id } })).toBe(1);
      expect((await page.request.delete("/api/occ/applications/" + ownId)).status()).toBe(200);
      expect(await db.occApplication.count({ where: { userId: e2eUser.id } })).toBe(0);
    } finally { await db.user.delete({ where: { id: other.id } }); }
  });

  test("a conversation cannot retain a foreign CV reference", async ({ page, db, e2eUser }) => {
    const other = await db.user.create({ data: { name: "Separate CV owner" } });
    try {
      const doc = await db.document.create({ data: { userId: other.id, title: "Private CV", data: JSON.parse(JSON.stringify(sampleCV)) } });
      const saved = await page.request.post("/api/occ/conversations", { data: {
        title: "Synthetic conversation", primaryAgent: "review", usedAgents: ["review"],
        turns: [{ role: "you", text: "Review my experience." }], context: { cvDocumentId: doc.id, jobDescription: null },
      } });
      expect(saved.status()).toBe(201);
      const { id } = await saved.json();
      const record = await db.occConversation.findFirst({ where: { id, userId: e2eUser.id } });
      expect(record).not.toBeNull();
      expect(record?.cvDocumentId).toBeNull();
      const detail = await page.request.get("/api/occ/conversations/" + id);
      expect(detail.status()).toBe(200);
      expect(JSON.stringify(await detail.json())).not.toContain(doc.id);
    } finally { await db.user.delete({ where: { id: other.id } }); }
  });
});

test.describe("V4 anonymous and unverified resource access", () => {
  test.skip(process.env.ORIRE_V4_ENABLED !== "true" || process.env.ORIRE_V4_ROLLOUT_MODE !== "public" || process.env.ORIRE_OCC_ENABLED !== "true", "Run on the isolated public V4 regression server");
  test("anonymous and unverified Free callers cannot read or mutate retained resources", async ({ page }) => {
    for (const signedIn of [false, true]) {
      if (signedIn) await signIn(page);
      for (const url of ["/api/occ/applications", "/api/occ/versions", "/api/occ/conversations"]) {
        expect((await page.request.get(url)).status(), url).toBe(403);
        expect((await page.request.post(url, { data: {} })).status(), url).toBe(403);
      }
      for (const url of ["/api/occ/chat", "/api/occ/interview", "/api/occ/advise", "/api/occ/match"]) {
        expect((await page.request.post(url, { data: {} })).status(), url).toBe(403);
      }
    }
  });
});
