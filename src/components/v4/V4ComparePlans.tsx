"use client";

import Link from "next/link";
import { PlanCards } from "@/components/landing/PlanCards";
import { useUsageStore } from "@/lib/store/usageStore";
import { V4_PLAN_HREF } from "@/lib/v4/nav";
import { V4ReturnLink } from "./V4ReturnLink";
import "@/components/landing/landing.css";

/** Plan comparison inside the workspace, so the screen behind it and an open Copilot chat are kept. */
export function V4ComparePlans() {
  const plan = useUsageStore(s => s.summary?.plan);
  return (
    <div className="v4-scroll">
      <header className="v4-head">
        <V4ReturnLink />
        <h1>Compare plans</h1>
        <p>Prices are in US dollars (USD). Paid plans renew monthly until cancelled.</p>
      </header>
      <section className="lp v4-compare" aria-label="Pricing">
        <PlanCards onChoose={() => undefined} memberAction={(p, className) => p.id === plan
          ? <span className="v4-compare-current">Your current plan</span>
          : <Link className={className} href={V4_PLAN_HREF}>{`Choose ${p.label}`}</Link>} />
      </section>
    </div>
  );
}
