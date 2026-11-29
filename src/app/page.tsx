"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef } from "react";
import { useSession } from "next-auth/react";
import { useUIStore, readGuestFlag } from "@/lib/store/uiStore";
import { AuthOverlay } from "@/components/auth/AuthOverlay";
import { Landing } from "@/components/landing/Landing";
import { clearResumeOverlay, RESUME_SCRIPT } from "@/lib/resume";
import { classicChosen, setClassicChosen, wantsClassic } from "@/lib/v4/classic";

// Keep editor, AI and export dependencies out of anonymous landing requests.
// SSR stays enabled so a seeded authenticated session still receives its shell.
const WorkspaceApp = dynamic(() => import("@/components/WorkspaceApp"));

export default function Home() {
  const { status } = useSession();
  const explored = useUIStore((s) => s.explored);
  const setExplored = useUIStore((s) => s.setExplored);
  // Restore a returning guest after hydration (SSR always renders the landing).
  useEffect(() => {
    if (readGuestFlag()) setExplored(true);
  }, [setExplored]);
  // A visitor with nothing to resume sees the landing right away.
  useEffect(() => {
    if (status === "unauthenticated" && !readGuestFlag()) clearResumeOverlay();
  }, [status]);
  useEffect(() => {
    const t = setTimeout(clearResumeOverlay, 8000);
    return () => clearTimeout(t);
  }, []);
  // The proxy handles every page load. This covers signing in on this very page, which needs no reload:
  // when the session appears here, ask /enter and move on only if the account may use v4.
  const prevStatus = useRef(status);
  useEffect(() => {
    const was = prevStatus.current;
    prevStatus.current = status;
    if (was !== "unauthenticated" || status !== "authenticated" || classicChosen()) return;
    fetch(`/enter${window.location.search}`, { headers: { accept: "application/json" }, cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { to?: string | null } | null) => {
        if (d?.to) window.location.assign(d.to);
      })
      .catch(() => {});
  }, [status]);
  // `/?classic=1` keeps a browser on this page (the proxy sets the cookie); tidy the URL.
  useEffect(() => {
    if (!wantsClassic(window.location.search)) return;
    setClassicChosen(true);
    window.history.replaceState(null, "", "/");
  }, []);
  const showWorkspace = status === "authenticated" || (status === "unauthenticated" && explored);
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: RESUME_SCRIPT }} />
      <div className="resume-overlay" role="status" aria-live="polite">
        <span className="resume-spin" aria-hidden="true" />
        Refreshing your workspace…
      </div>
      {showWorkspace ? <WorkspaceApp /> : <Landing />}
      <AuthOverlay />
    </>
  );
}
