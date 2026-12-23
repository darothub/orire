"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { usePlanStore } from "@/lib/store/planStore";
import { useUIStore } from "@/lib/store/uiStore";
import { analytics } from "@/lib/analytics/events";
import { devSetPlan, readEntitlement } from "@/app/actions/refine";
import {
  billingDetail,
  cancelSubscription,
  resumeSubscription,
  startCheckout,
  switchPlan,
  type BillingDetail,
} from "@/app/actions/billing";
import { formatBillingDate, subscriptionLine } from "@/lib/billing/summary";
import { canEmbedCheckout } from "@/lib/billing/stripe-client";
import { PLANS, type PlanId } from "@/lib/plan/plan";

export type PlanBusy = PlanId | "cancel" | "resume" | "card" | null;

/**
 * Subscribe, switch, cancel, resume and update-card actions shared by the
 * classic plan panel and the v4 account page. The webhook remains the
 * authoritative writer; this only talks to the existing server actions.
 */
export function usePlanBilling() {
  const { status } = useSession();
  const signedIn = status === "authenticated";
  const plan = usePlanStore((s) => s.plan);
  const setPlan = usePlanStore((s) => s.setPlan);
  const syncFromServer = usePlanStore((s) => s.syncFromServer);
  const openAuth = useUIStore((s) => s.openAuth);
  const used = usePlanStore((s) => s.refineUsed());

  const [billing, setBilling] = useState<BillingDetail | null>(null);
  const [busy, setBusy] = useState<PlanBusy>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [checkoutPlan, setCheckoutPlan] = useState<PlanId | null>(null);
  const [cardOpen, setCardOpen] = useState(false);

  const useStripe = signedIn && billing?.configured === true;
  const subLine = billing ? subscriptionLine(billing) : null;

  const refresh = async () => {
    const [b, ent] = await Promise.all([billingDetail(), readEntitlement()]);
    setBilling(b);
    if (ent) syncFromServer({ plan: ent.plan, usedThisMonth: ent.usedThisMonth });
  };

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!signedIn) {
        if (!cancelled) setBilling(null);
        return;
      }
      const [b, ent] = await Promise.all([billingDetail(), readEntitlement()]);
      if (cancelled) return;
      setBilling(b);
      if (ent) syncFromServer({ plan: ent.plan, usedThisMonth: ent.usedThisMonth });
      if (typeof window !== "undefined") {
        const params = new URLSearchParams(window.location.search);
        const flag = params.get("billing");
        if (flag) {
          if (flag === "success") setNotice("Subscription active, welcome aboard.");
          else if (flag === "cancelled") setNotice("Checkout cancelled, no changes made.");
          else if (flag === "processing") setNotice("Finishing up your subscription…");
          else if (flag === "card") setNotice("Card updated.");
          params.delete("billing");
          const qs = params.toString();
          window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [signedIn, syncFromServer]);

  const redirect = (url: string) => {
    if (typeof window !== "undefined") window.location.assign(url);
  };

  const doCancel = async () => {
    setNotice(null);
    setBusy("cancel");
    const r = await cancelSubscription();
    if (r.ok) {
      await refresh();
      const end = formatBillingDate(billing?.renewsAt ?? null);
      setNotice(end ? `Cancellation scheduled, access continues until ${end}.` : "Cancellation scheduled.");
    } else {
      setNotice(r.error ?? "Could not cancel.");
    }
    setBusy(null);
  };

  const doResume = async () => {
    setNotice(null);
    setBusy("resume");
    const r = await resumeSubscription();
    if (r.ok) {
      await refresh();
      setNotice("Subscription resumed, your plan will keep renewing.");
    } else {
      setNotice(r.error ?? "Could not resume.");
    }
    setBusy(null);
  };

  const onCardUpdated = async () => {
    setCardOpen(false);
    setNotice("Card updated.");
    await refresh();
  };

  const pick = async (id: PlanId) => {
    setNotice(null);
    if (!signedIn) {
      if (id !== "free") {
        analytics.paywallSignupPrompt(id);
        openAuth("signup");
        return;
      }
      setPlan(id);
      return;
    }

    if (useStripe) {
      if (id === plan) return;

      if (id === "free") {
        if (billing?.hasSubscription) await doCancel();
        return;
      }

      if (billing?.hasSubscription) {
        setBusy(id);
        const r = await switchPlan(id);
        if (r.ok) {
          await refresh();
          setNotice(`Switched to ${PLANS[id].label}.`);
        } else {
          setNotice(r.error ?? "Could not change your plan.");
        }
        setBusy(null);
        return;
      }

      if (canEmbedCheckout()) {
        analytics.checkoutStarted(id, "embedded");
        setCheckoutPlan(id);
        return;
      }
      setBusy(id);
      analytics.checkoutStarted(id, "hosted");
      const r = await startCheckout(id);
      if (r.url) redirect(r.url);
      else {
        setNotice(r.error ?? "Could not start checkout.");
        setBusy(null);
      }
      return;
    }

    const r = await devSetPlan(id);
    if (r) syncFromServer({ plan: r.plan, usedThisMonth: r.usedThisMonth });
  };

  const cardLabel = billing?.card
    ? `${(billing.card.brand ?? "card").replace(/\b\w/, (c) => c.toUpperCase())} •••• ${billing.card.last4 ?? "····"}`
    : null;

  return {
    signedIn,
    plan,
    used,
    billing,
    busy,
    notice,
    checkoutPlan,
    setCheckoutPlan,
    cardOpen,
    setCardOpen,
    useStripe,
    subLine,
    cardLabel,
    pick,
    doCancel,
    doResume,
    onCardUpdated,
  };
}

