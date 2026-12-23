"use client";

import "@/components/occ4/occ4.css";
import { Occ4Applications } from "@/components/occ4/Occ4Applications";

/** Application tracker. The same board Copilot can show, on its own page. */
export function V4Applications() {
  return (
    <div className="v4-scroll">
      <header className="v4-head">
        <h1>Applications</h1>
        <p>Track where each application stands. Saved to your account. No CV or job description is stored here.</p>
      </header>
      <Occ4Applications page />
    </div>
  );
}
