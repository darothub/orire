import { randomUUID } from "node:crypto";
import { test, expect } from "./fixtures";
import { reserveUsage, refundPeriod, periodFor, applyStripeSubscription } from "../src/lib/entitlement/entitlement";
import { processWebhookEvent } from "../src/lib/billing/webhookDedupe";

test("R2.7 quota admits only the cap under concurrency and refunds once", async ({ db, e2eUser }) => {
  const reservations = await Promise.all(Array.from({ length: 15 }, () => reserveUsage(e2eUser.id, "chat", "free")));
  const admitted = reservations.filter((undo) => undo !== null);
  expect(admitted).toHaveLength(5);
  const where = { userId_metric_period: { userId: e2eUser.id, metric: "chat", period: "lifetime" } };
  expect((await db.usageCounter.findUniqueOrThrow({ where })).count).toBe(5);
  await Promise.all([admitted[0]!(), admitted[0]!(), admitted[0]!()]);
  expect((await db.usageCounter.findUniqueOrThrow({ where })).count).toBe(4);
  expect(await reserveUsage(e2eUser.id, "chat", "free")).not.toBeNull();
  await Promise.all(Array.from({ length: 15 }, () => refundPeriod(e2eUser.id, "chat", "lifetime")));
  expect((await db.usageCounter.findUniqueOrThrow({ where })).count).toBe(0);
});

test("R2.7 coach reservations cannot overspend the monthly cap", async ({ db, e2eUser }) => {
  const results = await Promise.all(Array.from({ length: 20 }, () => reserveUsage(e2eUser.id, "coach", "pro")));
  expect(results.filter(Boolean)).toHaveLength(10);
  const row = await db.usageCounter.findUniqueOrThrow({ where: { userId_metric_period: {
    userId: e2eUser.id, metric: "coach", period: periodFor("pro", "coach"),
  } } });
  expect(row.count).toBe(10);
});

test("R2.7 webhook ledger and entitlement writes roll back together and retry once", async ({ db, e2eUser }) => {
  const id = `evt_test_${randomUUID()}`;
  const customer = `cus_test_${randomUUID()}`;
  await db.entitlement.create({ data: { userId: e2eUser.id, plan: "free", stripeCustomerId: customer } });
  const state = { plan: "pro" as const, status: "active", stripeSubscriptionId: `sub_test_${randomUUID()}`, currentPeriodEnd: null };
  try {
    await expect(processWebhookEvent(id, "updated", async (tx) => {
      await applyStripeSubscription(customer, state, tx);
      throw new Error("injected failure after mutation");
    })).rejects.toThrow("injected failure");
    expect(await db.processedWebhookEvent.findUnique({ where: { id } })).toBeNull();
    expect((await db.entitlement.findUniqueOrThrow({ where: { userId: e2eUser.id } })).plan).toBe("free");
    let applied = 0;
    const process = () => processWebhookEvent(id, "updated", async (tx) => {
      await applyStripeSubscription(customer, state, tx);
      applied++;
    });
    const results = await Promise.all([process(), process(), process()]);
    expect(results.filter(result => result.claimed)).toHaveLength(1);
    expect(applied).toBe(1);
    expect((await db.entitlement.findUniqueOrThrow({ where: { userId: e2eUser.id } })).plan).toBe("pro");
  } finally {
    await db.processedWebhookEvent.deleteMany({ where: { id } });
  }
});
