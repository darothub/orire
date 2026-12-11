import { randomUUID } from "node:crypto";
import { test, expect } from "./fixtures";
import { refundPeriod, periodFor, applyStripeSubscription, claimDownload, claimCoachStep } from "../src/modules/billing/infrastructure/entitlements";
import { createReservationService } from "../src/modules/billing/infrastructure/reservations";
import type { Metric, PlanId } from "../src/modules/billing/contracts";
import { processWebhookEvent } from "../src/modules/billing/infrastructure/webhookDedupe";

const reservations = createReservationService();
async function reserveUsage(userId: string, metric: Metric, plan: PlanId) {
  const reservation = await reservations.reserve(userId, metric, plan);
  return reservation ? () => reservations.refund(userId, reservation.id).then(() => {}) : null;
}

test("R2.7 quota admits only the cap under concurrency and refunds once", async ({ db, e2eUser }) => {
  const reservations = await Promise.all(Array.from({ length: 15 }, () => reserveUsage(e2eUser.id, "chat", "free")));
  const admitted = reservations.filter((undo) => undo !== null);
  expect(admitted).toHaveLength(5);
  expect(await db.meterReservation.count({ where: { userId: e2eUser.id } })).toBe(5);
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


test("R2.7.2 persisted IDs survive service replacement and refund once across clients", async ({ db, e2eUser }) => {
  const first = createReservationService(db);
  const second = createReservationService();
  const id = randomUUID();
  const charged = await first.reserve(e2eUser.id, "chat", "free", id);
  expect(charged).not.toBeNull();
  const replays = await Promise.all(Array.from({ length: 8 }, () => second.reserve(e2eUser.id, "chat", "free", id)));
  expect(replays.every(row => row?.id === id && row.replayed)).toBe(true);
  const where = { userId_metric_period: { userId: e2eUser.id, metric: "chat", period: "lifetime" } };
  expect((await db.usageCounter.findUniqueOrThrow({ where })).count).toBe(1);
  expect(await second.refund("another-owner", id)).toBe(false);
  const refunds = await Promise.all([first.refund(e2eUser.id, id), second.refund(e2eUser.id, id), first.refund(e2eUser.id, id)]);
  expect(refunds.filter(Boolean)).toHaveLength(1);
  expect((await db.usageCounter.findUniqueOrThrow({ where })).count).toBe(0);
  expect(await second.reserve(e2eUser.id, "chat", "free", id)).toBeNull();
  await expect(first.reserve("another-owner", "chat", "free", id)).rejects.toThrow("identity mismatch");
});

test("R2.7.2 failed refund rolls back its ledger transition", async ({ db, e2eUser }) => {
  const service = createReservationService(db);
  const reservation = await service.reserve(e2eUser.id, "chat", "free");
  expect(reservation).not.toBeNull();
  const where = { userId_metric_period: { userId: e2eUser.id, metric: "chat", period: "lifetime" } };
  await db.usageCounter.update({ where, data: { count: 0 } });
  await expect(service.refund(e2eUser.id, reservation!.id)).rejects.toThrow("missing or empty");
  expect((await db.meterReservation.findUniqueOrThrow({ where: { id: reservation!.id } })).state).toBe("charged");
  await db.usageCounter.update({ where, data: { count: 1 } });
  expect(await service.refund(e2eUser.id, reservation!.id)).toBe(true);
});

test("R2.7.2 concurrent retries of a new reservation ID debit once", async ({ db, e2eUser }) => {
  const service = createReservationService(db);
  const id = randomUUID();
  const results = await Promise.all(Array.from({ length: 8 }, () => service.reserve(e2eUser.id, "chat", "free", id)));
  expect(results.every(result => result?.id === id)).toBe(true);
  expect(results.filter(result => !result?.replayed)).toHaveLength(1);
  expect(await db.meterReservation.count({ where: { userId: e2eUser.id } })).toBe(1);
  expect((await db.usageCounter.findUniqueOrThrow({ where: { userId_metric_period: { userId: e2eUser.id, metric: "chat", period: "lifetime" } } })).count).toBe(1);
});


test("R2.7.2 account deletion cascades durable meter records", async ({ db, e2eUser }) => {
  const service = createReservationService(db);
  const reservation = await service.reserve(e2eUser.id, "chat", "free");
  expect(reservation).not.toBeNull();
  await db.user.delete({ where: { id: e2eUser.id } });
  expect(await db.meterReservation.findUnique({ where: { id: reservation!.id } })).toBeNull();
  expect(await service.refund(e2eUser.id, reservation!.id)).toBe(false);
});


test("R2.7.3 Classic download admission stays capped under concurrency", async ({ db, e2eUser }) => {
  const results = await Promise.all(Array.from({ length: 12 }, () => claimDownload(e2eUser.id)));
  expect(results.filter(result => result.allowed)).toHaveLength(3);
  const counter = await db.usageCounter.findUniqueOrThrow({ where: { userId_metric_period: {
    userId: e2eUser.id, metric: "download", period: "lifetime",
  } } });
  expect(counter.count).toBe(3);
  expect(await db.meterReservation.count({ where: { userId: e2eUser.id, metric: "download" } })).toBe(3);
});

test("R2.7.3 coach follow-up admission never exceeds the run step budget", async ({ db, e2eUser }) => {
  const runId = `run-${randomUUID()}`;
  const results = await Promise.all(Array.from({ length: 20 }, () => claimCoachStep(e2eUser.id, runId)));
  expect(results.filter(Boolean)).toHaveLength(6);
  expect((await db.usageCounter.findUniqueOrThrow({ where: { userId_metric_period: {
    userId: e2eUser.id, metric: "coach-steps", period: runId,
  } } })).count).toBe(6);
});

test("R2.7.4 parallel successful refine runs debit only available quota", async ({ db, e2eUser }) => {
  const { recordRefineSuccess } = await import("../src/modules/billing/infrastructure/refineAccounting");
  const results = await Promise.all(Array.from({ length: 12 }, () => recordRefineSuccess(e2eUser.id, "free", randomUUID(), db)));
  expect(results.filter(Boolean)).toHaveLength(3);
  expect(await db.consumedRefineRun.count({ where: { userId: e2eUser.id } })).toBe(3);
  expect((await db.usageCounter.findUniqueOrThrow({ where: { userId_metric_period: { userId: e2eUser.id, metric: "refine", period: "lifetime" } } })).count).toBe(3);
});

test("R2.7.4 refine retry and compare successes charge once, with ownership checks", async ({ db, e2eUser }) => {
  const { recordRefineSuccess } = await import("../src/modules/billing/infrastructure/refineAccounting");
  const runId = randomUUID();
  expect((await Promise.all(Array.from({ length: 8 }, () => recordRefineSuccess(e2eUser.id, "free", runId, db)))).every(Boolean)).toBe(true);
  expect((await db.usageCounter.findUniqueOrThrow({ where: { userId_metric_period: { userId: e2eUser.id, metric: "refine", period: "lifetime" } } })).count).toBe(1);
  await expect(recordRefineSuccess("foreign", "free", runId, db)).rejects.toThrow("ownership mismatch");
});

test("R2.7.4 refine counter failure rolls back the claim for safe retry", async ({ db, e2eUser }) => {
  const { recordRefineSuccess } = await import("../src/modules/billing/infrastructure/refineAccounting");
  const runId = randomUUID();
  const failing = { $transaction: (work: (tx: unknown) => Promise<unknown>) => db.$transaction(tx => work({
    consumedRefineRun: tx.consumedRefineRun,
    usageCounter: { createMany: tx.usageCounter.createMany.bind(tx.usageCounter), updateMany: async () => { throw new Error("injected debit failure"); } },
  })) } as unknown as Pick<typeof db, "$transaction">;
  await expect(recordRefineSuccess(e2eUser.id, "free", runId, failing)).rejects.toThrow("injected debit failure");
  expect(await db.consumedRefineRun.findUnique({ where: { runId } })).toBeNull();
  expect(await recordRefineSuccess(e2eUser.id, "free", runId, db)).toBe(true);
});

test("R2.7.4 unlinked subscription events remain retryable until linkage completes", async ({ db, e2eUser }) => {
  const { reconcileSubscription } = await import("../src/modules/billing/infrastructure/reconciliation");
  const id = `evt_${randomUUID()}`;
  const customer = `cus_${randomUUID()}`;
  const snapshot = { plan: "pro" as const, status: "active", stripeSubscriptionId: `sub_${randomUUID()}`, currentPeriodEnd: null };
  let loads = 0;
  const load = async () => { loads++; return snapshot; };
  try {
    await expect(reconcileSubscription(id, "updated", customer, load)).rejects.toThrow("not linked");
    expect(await db.processedWebhookEvent.findUnique({ where: { id } })).toBeNull();
    await db.entitlement.create({ data: { userId: e2eUser.id, stripeCustomerId: customer } });
    expect(await reconcileSubscription(id, "updated", customer, load)).toEqual({ claimed: true });
    expect(await reconcileSubscription(id, "updated", customer, load)).toEqual({ claimed: false });
    expect(loads).toBe(1);
    expect((await db.entitlement.findUniqueOrThrow({ where: { userId: e2eUser.id } })).plan).toBe("pro");
  } finally { await db.processedWebhookEvent.deleteMany({ where: { id } }); }
});

test("R2.7.4 stale in-flight subscription snapshots refetch after a competing commit", async ({ db, e2eUser }) => {
  const { reconcileSubscription } = await import("../src/modules/billing/infrastructure/reconciliation");
  const customer = `cus_${randomUUID()}`;
  const ids = [`evt_${randomUUID()}`, `evt_${randomUUID()}`];
  await db.entitlement.create({ data: { userId: e2eUser.id, stripeCustomerId: customer } });
  let notify!: () => void;
  const started = new Promise<void>(resolve => { notify = resolve; });
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let loads = 0;
  const current = { plan: "career" as const, status: "active", stripeSubscriptionId: `sub_${randomUUID()}`, currentPeriodEnd: null };
  const old = reconcileSubscription(ids[0], "old-event", customer, async () => {
    loads++;
    if (loads === 1) { notify(); await held; return { ...current, plan: "pro" }; }
    return current;
  });
  try {
    await started;
    try { await reconcileSubscription(ids[1], "new-event", customer, async () => current); }
    finally { release(); }
    await old;
    expect(loads).toBe(2);
    const row = await db.entitlement.findUniqueOrThrow({ where: { userId: e2eUser.id } });
    expect(row.plan).toBe("career");
    expect(row.billingRevision).toBe(2);
  } finally { release(); await db.processedWebhookEvent.deleteMany({ where: { id: { in: ids } } }); }
});
