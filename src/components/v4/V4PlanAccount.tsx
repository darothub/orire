"use client";

import { useEffect, useState } from "react";
import { CheckoutModal } from "@/components/CheckoutModal";
import { UpdateCardModal } from "@/components/billing/UpdateCardModal";
import { usePlanBilling } from "@/components/billing/usePlanBilling";
import { Button } from "@/components/ui/Button";
import { formatBillingDate } from "@/lib/billing/summary";
import { PLANS, nextPlan, type PlanId } from "@/lib/plan/plan";
import { useUsageStore } from "@/lib/store/usageStore";
import { accountTiles, changeDetail, changeLabel, changeTargets, upgradeCaption } from "./accountPlan";

/**
 * v4 Plan & billing as an account page: current plan, real meters, payment,
 * and a secondary change-plan list. Classic PlanPanel is unchanged.
 */
export function V4PlanAccount() {
  const {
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
  const summary = useUsageStore((s) => s.summary);
  const accountId = useUsageStore((s) => s.accountId);
  const refreshUsage = useUsageStore((s) => s.refresh);
  const [confirmingCancel, setConfirmingCancel] = useState(false);

  useEffect(() => {
    if (accountId) void refreshUsage(accountId);
  }, [accountId, plan, refreshUsage]);

  const subscribed = Boolean(useStripe && billing?.hasSubscription);
  const cancelling = Boolean(subscribed && billing?.cancelAtPeriodEnd);
  const renews = formatBillingDate(billing?.renewsAt ?? null);
  const price = billing?.amount ?? PLANS[plan].price;
  const next = plan === "free" ? nextPlan(plan) : null;
  const tiles = accountTiles(plan, summary?.plan === plan ? summary.metrics : null, used);
  const targets = changeTargets(plan, subscribed);

  const status = cancelling
    ? renews ? `Cancels on ${renews}. You keep access until then.` : "Cancellation scheduled. You keep access until the period ends."
    : plan === "free"
    ? cardLabel
      ? "Lifetime limits. Nothing renews."
      : "Lifetime limits. Nothing renews, and there is no card on file."
      : subLine
        ? price > 0 ? `$${price} / month · ${subLine.text}` : subLine.text
        : price > 0 ? `$${price} / month` : PLANS[plan].blurb;

  return (
    <div className="v4-account">
      {notice && <p className="v4-note" role="status">{notice}</p>}

      <section className="v4-account-hero" aria-labelledby="v4-current-plan">
        <div>
          <p className="v4-account-kicker">Current plan</p>
          <h2 id="v4-current-plan">{PLANS[plan].label}</h2>
          <p>{status}</p>
        </div>
        {next && (
          <div className="v4-account-cta">
            <Button onClick={() => void pick(next.id)} disabled={busy !== null}>
              {busy === next.id ? "Starting…" : `Upgrade to ${next.label} · $${next.price}/month`}
            </Button>
            <small>{upgradeCaption(next.id)}</small>
          </div>
        )}
      </section>

      <dl className="v4-account-stats">
        {tiles.map((tile) => (
          <div key={tile.metric}>
            <dt>{tile.label}</dt>
            <dd>{tile.value}<small>{tile.hint}</small></dd>
            <div className="v4-account-meter" aria-hidden>
              {tile.percent !== null && <span style={{ width: `${tile.percent}%` }} />}
            </div>
          </div>
        ))}
      </dl>

      <div className="v4-account-split">
        <section className="v4-account-panel" aria-labelledby="v4-payment">
          <h3 id="v4-payment">Payment</h3>
          <div className="v4-account-row">
            <span>{cardLabel ?? "Card"}</span>
            {subscribed ? (
              <button type="button" className="v4-account-link" onClick={() => setCardOpen(true)} disabled={busy === "card"}>
                Update card
              </button>
            ) : (
              <strong>None</strong>
            )}
          </div>
          <div className="v4-account-row">
            <span>Renewal</span>
            <strong>{cancelling ? `Cancels ${renews ?? "soon"}` : renews && plan !== "free" ? renews : "None"}</strong>
          </div>
          {subscribed && (
            <div className="v4-account-row">
              <span>Subscription</span>
              {cancelling ? (
                <button type="button" className="v4-account-link" onClick={() => void doResume()} disabled={busy === "resume"}>
                  {busy === "resume" ? "Resuming…" : "Resume subscription"}
                </button>
              ) : (
                <button type="button" className="v4-account-danger" onClick={() => setConfirmingCancel(true)} disabled={busy === "cancel"} aria-expanded={confirmingCancel}>
                  Cancel subscription
                </button>
              )}
            </div>
          )}
          {confirmingCancel && subscribed && !cancelling && (
            <div className="v4-account-confirm" role="group" aria-label={`Cancel ${PLANS[plan].label}`}>
              <strong>Cancel {PLANS[plan].label}?</strong>
              <p>You keep this plan until {renews ?? "the end of this period"}. Nothing is charged again.</p>
              <div>
                <Button onClick={() => setConfirmingCancel(false)}>Keep {PLANS[plan].label}</Button>
                <button type="button" className="v4-account-cancel" onClick={() => void doCancel()} disabled={busy === "cancel"}>
                  {busy === "cancel" ? "Cancelling…" : renews ? `Cancel on ${renews}` : "Cancel at period end"}
                </button>
              </div>
            </div>
          )}
        </section>

        <section className="v4-account-panel" aria-labelledby="v4-change-plan">
          <h3 id="v4-change-plan">Change plan</h3>
          {targets.map((id) => (
            <PlanRow key={id} id={id} current={plan} busy={busy === id} disabled={busy !== null} onPick={() => void pick(id)} />
          ))}
        </section>
      </div>

      {checkoutPlan && <CheckoutModal plan={checkoutPlan} onClose={() => setCheckoutPlan(null)} />}
      {cardOpen && <UpdateCardModal onClose={() => setCardOpen(false)} onDone={() => void onCardUpdated()} />}
    </div>
  );
}

function PlanRow({
  id,
  current,
  busy,
  disabled,
  onPick,
}: {
  id: PlanId;
  current: PlanId;
  busy: boolean;
  disabled: boolean;
  onPick: () => void;
}) {
  const label = changeLabel(id, current);
  const name = id === "free" ? "Select Free" : `${label} to ${PLANS[id].label}`;
  return (
    <div className="v4-account-row v4-account-plan">
      <span>
        <strong>{PLANS[id].label}{PLANS[id].price ? ` · $${PLANS[id].price}` : ""}</strong>
        <small>{changeDetail(id)}</small>
      </span>
      <Button variant="ghost" size="sm" onClick={onPick} disabled={disabled} aria-label={name}>
        {busy ? "…" : label}
      </Button>
    </div>
  );
}
