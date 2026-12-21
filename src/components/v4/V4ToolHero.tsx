"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useTargetStore, isIdealStale } from "@/lib/store/targetStore";
import { V4_JOB_HREF } from "@/lib/v4/nav";

export function wordCount(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

/** The shared header for the Studio tools: eyebrow, title, one line and actions. */
export function V4ToolHero({ eyebrow, title, sub, chips, actions, children }: {
  eyebrow: string; title: string; sub: string; chips?: ReactNode; actions?: ReactNode; children?: ReactNode;
}) {
  return (
    <header className="v4-tool-hero">
      <div className="v4-tool-hero-row">
        <div className="v4-tool-hero-copy">
          <span className="v4-eyebrow">{eyebrow}</span>
          <h2 className="v4-page-title">{title}</h2>
          <p>{sub}</p>
          {chips && <div className="v4-pills">{chips}</div>}
        </div>
        {actions && <div className="v4-tool-hero-actions">{actions}</div>}
      </div>
      {children}
    </header>
  );
}

/** A one-line summary of the Studio job description with a link to its screen. */
export function V4JobContext() {
  const jd = useTargetStore((s) => s.jd);
  const label = useTargetStore((s) => (isIdealStale(s) ? "" : s.label));
  const words = wordCount(jd);
  return (
    <div className="v4-jobctx" role="group" aria-label="Role in use">
      <span className="v4-jobctx-icon" aria-hidden>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 7h16a1 1 0 011 1v11a1 1 0 01-1 1H4a1 1 0 01-1-1V8a1 1 0 011-1zM9 7V5a2 2 0 012-2h2a2 2 0 012 2v2M3 13h18" /></svg>
      </span>
      <span className="v4-jobctx-text">
        <b>{words ? label || "Job description added" : "No job description yet"}</b>
        <small>{words ? `${words} words · shared with Simulate, Refine, Interview and Copilot` : "Add one to tailor this screen to a role."}</small>
      </span>
      <Link href={V4_JOB_HREF} className="or-btn">Open job description</Link>
    </div>
  );
}
