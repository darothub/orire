"use client";

import { V4PlanAccount } from "./V4PlanAccount";

/**
 * Plan and billing inside v4. Stripe still returns to `/?billing=...`; the home
 * page forwards those visits here, and the account page shows the result.
 */
export function V4Plan() {
  return (
    <div className="v4-scroll">
      <header className="v4-head">
        <h1>Plan &amp; billing</h1>
      </header>
      <V4PlanAccount />
    </div>
  );
}
