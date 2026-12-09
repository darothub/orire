/**
 * orire — Stripe webhook (Phase B2).
 *
 * The authoritative writer of paid `Entitlement` state. Checkout and the
 * Customer Portal both fan out to subscription lifecycle events which we map
 * to plan changes here. Signature is verified against `STRIPE_WEBHOOK_SECRET`
 * over the raw request body, so this route must NOT parse JSON first.
 */

import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { getStripe, isStripeConfigured } from "@/lib/billing/stripe";
import { reconcileSubscription } from "@/lib/entitlement/entitlement";
import { loadSubscriptionSnapshot } from "@/lib/billing/subscriptionSnapshot";
import { processWebhookEvent } from "@/lib/billing/webhookDedupe";
import { logger } from "@/lib/obs/logger";

export const runtime = "nodejs";
// Never cache; every event must hit the handler.
export const dynamic = "force-dynamic";

/** Resolve the customer id from a Stripe object that may inline or reference it. */
function customerId(value: string | { id: string } | null | undefined): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

export async function POST(req: Request) {
  if (!isStripeConfigured() || !process.env.STRIPE_WEBHOOK_SECRET) {
    return NextResponse.json({ error: "Billing not configured." }, { status: 503 });
  }

  const sig = req.headers.get("stripe-signature");
  if (!sig) return NextResponse.json({ error: "Missing signature." }, { status: 400 });

  const stripe = getStripe();
  const raw = await req.text();

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(raw, sig, process.env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Invalid signature.";
    return NextResponse.json({ error: `Webhook signature failed: ${message}` }, { status: 400 });
  }

  try {
    const isSubscription = ["customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted"].includes(event.type);
    const checkout = event.type === "checkout.session.completed" ? event.data.object as Stripe.Checkout.Session : null;
    const object = event.data.object as { customer?: string | { id: string } | null };
    const customer = customerId(object.customer);
    const relevant = isSubscription || (checkout && customerId(checkout.subscription));
    if (relevant && !customer) throw new Error("Missing subscription customer.");
    const claim = relevant && customer
      ? await reconcileSubscription(event.id, event.type, customer, id => loadSubscriptionSnapshot(id, params => stripe.subscriptions.list(params)))
      : await processWebhookEvent(event.id, event.type, async () => {});
    if (!claim.claimed) return NextResponse.json({ received: true, duplicate: true });
  } catch (err) {
    // The transaction rolled back the claim and mutations, so retries remain safe.
    const message = err instanceof Error ? err.message : "Handler error.";
    logger.error("webhook.handler_failed", { eventId: event.id, type: event.type, message });
    return NextResponse.json({ error: message }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}
