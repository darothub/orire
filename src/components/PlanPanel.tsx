"use client";

import { useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { useViewStore } from "@/lib/store/viewStore";
import { formatBillingDate } from "@/lib/billing/summary";
import { CheckoutModal } from "@/components/CheckoutModal";
import { UpdateCardModal } from "@/components/billing/UpdateCardModal";
import { usePlanBilling } from "@/components/billing/usePlanBilling";
import { PLANS, PLAN_ORDER, refineCap, type PlanId } from "@/lib/plan/plan";

/**
 * Plan / subscription panel.
 *
 * When Stripe is configured, signed-in users subscribe, switch, cancel and
 * update their card entirely inside orire — the custom Payment Element form and
 * this billing panel stand in for Stripe-hosted Checkout and the Customer
 * Portal. The webhook remains the authoritative writer of the entitlement.
 * When Stripe is NOT configured (local dev), it falls back to the instant
 * `devSetPlan` switch so the gates can still be exercised end-to-end.
 */
export function PlanPanel() {
  const {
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
  } = usePlanBilling();

  // Deep-focus: the profile routes here with a hint of which section to show —
  // "plans" (the tier cards) or "billing" (card on file / cancel / resume). The
  // flash is toggled on the DOM node (not React state) so this stays a pure
  // side-effect.
  const focus = useViewStore((s) => s.focus);
  const clearFocus = useViewStore((s) => s.clearFocus);
  const gridRef = useRef<HTMLDivElement>(null);
  const billingRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!focus) return;
    const el = focus === "billing" ? billingRef.current : gridRef.current;
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "nearest" });
    clearFocus();
    if (focus === "billing") {
      el.classList.add("is-flash");
      const t = setTimeout(() => el.classList.remove("is-flash"), 1600);
      return () => clearTimeout(t);
    }
  }, [focus, clearFocus]);

  const cap = refineCap(plan);
  const pctUsed = cap ? Math.min(100, Math.round((used / cap) * 100)) : 0;

  return (
    <div className="plan-panel">
      <div className="plan-head">
        <span className="ed-label">Plan</span>
        <span className="conn-hint">
          {signedIn
            ? useStripe
              ? "Subscribe, switch, cancel or update your card right here, no redirects."
              : "Switch instantly to try each tier’s limits, enforced server-side against your account."
            : "Sign in to save your plan. Switching here is a local trial until you do."}
          {" "}Premium models are included on Career; Free and Pro run on budget and mid-tier
          models, that’s what keeps the flat price sustainable.
        </span>
      </div>

      <div className="plan-grid" ref={gridRef}>
        {PLAN_ORDER.map((id, i) => (
          <PlanCard
            key={id}
            id={id}
            active={id === plan}
            index={i}
            busy={busy === id}
            useStripe={useStripe}
            hasSubscription={Boolean(billing?.hasSubscription)}
            onPick={() => void pick(id)}
          />
        ))}
      </div>

      {notice && <div className="plan-notice" role="status">{notice}</div>}

      <div className="plan-usage" ref={billingRef}>
        <div className="plan-usage-row">
          <span className="ed-label">This month</span>
          <span className="plan-usage-count">
            {cap === null ? `${used} refines · unlimited` : `${used} / ${cap} refines`}
          </span>
        </div>
        {cap !== null && (
          <div className="plan-bar" aria-hidden>
            <motion.span
              className="plan-bar-fill"
              initial={false}
              animate={{ width: `${pctUsed}%` }}
              transition={{ type: "spring", stiffness: 200, damping: 26 }}
            />
          </div>
        )}

        {/* Custom in-app billing management (replaces the Stripe Customer Portal). */}
        {useStripe && billing?.hasSubscription && (
          <div className="billing-manage">
            {billing.cancelAtPeriodEnd ? (
              <div className="plan-subline is-warn">
                {(() => {
                  const end = formatBillingDate(billing.renewsAt);
                  return end ? `Cancels on ${end}, you keep access until then.` : "Cancellation scheduled.";
                })()}
              </div>
            ) : (
              subLine && (
                <div className={`plan-subline${subLine.tone === "warn" ? " is-warn" : ""}`}>
                  {subLine.text}
                </div>
              )
            )}

            <div className="billing-card-row">
              <span className="billing-card-label">
                {cardLabel ? `Card on file: ${cardLabel}` : "No card on file"}
              </span>
              <button
                className="billing-link"
                onClick={() => setCardOpen(true)}
                disabled={busy === "card"}
              >
                Update card
              </button>
            </div>

            <div className="billing-actions">
              {billing.cancelAtPeriodEnd ? (
                <button className="billing-btn" onClick={() => void doResume()} disabled={busy === "resume"}>
                  {busy === "resume" ? "Resuming…" : "Resume subscription"}
                </button>
              ) : (
                <button
                  className="billing-btn is-danger"
                  onClick={() => void doCancel()}
                  disabled={busy === "cancel"}
                >
                  {busy === "cancel" ? "Cancelling…" : "Cancel subscription"}
                </button>
              )}
            </div>
          </div>
        )}

        {/* No active subscription but a status worth surfacing (e.g. past_due). */}
        {useStripe && !billing?.hasSubscription && subLine && (
          <div className={`plan-subline${subLine.tone === "warn" ? " is-warn" : ""}`}>
            {subLine.text}
          </div>
        )}
      </div>

      {checkoutPlan && (
        <CheckoutModal plan={checkoutPlan} onClose={() => setCheckoutPlan(null)} />
      )}

      {cardOpen && (
        <UpdateCardModal onClose={() => setCardOpen(false)} onDone={() => void onCardUpdated()} />
      )}
    </div>
  );
}

function PlanCard({
  id,
  active,
  index,
  busy,
  useStripe,
  hasSubscription,
  onPick,
}: {
  id: PlanId;
  active: boolean;
  index: number;
  busy: boolean;
  useStripe: boolean;
  hasSubscription: boolean;
  onPick: () => void;
}) {
  const p = PLANS[id];
  const cta = active
    ? "Current"
    : !useStripe
      ? "Select"
      : id === "free"
        ? hasSubscription
          ? "Cancel"
          : "Select"
        : hasSubscription
          ? "Switch"
          : "Subscribe";
  return (
    <motion.button
      className={`plan-card${active ? " is-active" : ""}`}
      onClick={onPick}
      aria-pressed={active}
      disabled={busy}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.05 * index, duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      whileHover={{ y: -3 }}
    >
      <div className="plan-card-head">
        <strong>{p.label}</strong>
        <span className="plan-price">{p.price === 0 ? "Free" : `$${p.price}`}<em>{p.price ? "/mo" : ""}</em></span>
      </div>
      <span className="plan-blurb">{p.blurb}</span>
      <ul className="plan-perks">
        {p.perks.map((perk) => (
          <li key={perk}>{perk}</li>
        ))}
      </ul>
      <span className="plan-cta">{busy ? "…" : cta}</span>
      {active && (
        <motion.span layoutId="plan-ring" className="plan-ring" transition={{ type: "spring", stiffness: 300, damping: 30 }} />
      )}
    </motion.button>
  );
}
