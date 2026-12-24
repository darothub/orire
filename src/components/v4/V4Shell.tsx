"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { signOut, useSession } from "next-auth/react";
import { BrandMark } from "@/components/BrandMark";
import { CloudSync } from "@/components/auth/CloudSync";
import { useStorageScope } from "@/components/auth/StorageScope";
import { V4_COPILOT_HREF, V4_HOME_HREF, V4_NAV, V4_STUDIO_HREF } from "@/lib/v4/nav";
import { rememberScreen } from "@/lib/v4/returnPath";
import { setClassicChosen } from "@/lib/v4/classic";
import { useCollapsed } from "@/lib/v4/useCollapsed";
import { V4CoverLetterDraftProvider } from "./V4CoverLetterDraftProvider";
import "./v4.css";
import { CAREER_DATA_PAGE_VISIBLE } from "@/lib/legal/visibility";

// The authenticated conversation is not an SSR/SEO surface. Do not expose a
// server-rendered composer before its lazy client state can retain typed input.
const Copilot = dynamic(() => import("@/components/occ4/Occ4Workspace").then(module => module.Occ4Workspace), {
  ssr: false,
  loading: () => <p className="v4-copilot-loading" role="status">Opening Copilot…</p>,
});
const NARROW = "(max-width: 1100px)";
const subscribeNarrow = (notify: () => void) => {
  const media = window.matchMedia(NARROW);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
};
const readNarrow = () => window.matchMedia(NARROW).matches;
const serverNarrow = () => false;
const SPARK = "M12 3l1.8 4.6L18 9l-4.2 1.4L12 15l-1.8-4.6L6 9l4.2-1.4zM19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z";
const EXPAND = "M14 4h6v6m0-6-7 7M10 20H4v-6m0 6 7-7";
const DOCK = "M20 4l-7 7h6m-6 0V5M4 20l7-7H5m6 0v6";
type Mode = "closed" | "docked" | "expanded";

function Icon({ d }: { d: string }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
}

/** Close is a presentation action, not an unmount. The authenticated layout
 * retains one conversation, including in-flight requests and unsent input.
 */
export function V4Shell({ actorId, children }: { actorId: string; children: ReactNode }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const router = useRouter();
  const { data: session, status, update } = useSession();
  const narrow = useSyncExternalStore(subscribeNarrow, readNarrow, serverNarrow);
  const [collapsed, toggleCollapsed] = useCollapsed("menu");
  const [menuOver, setMenuOver] = useState(false);
  const bookmark = pathname === V4_COPILOT_HREF;
  const [presentation, setPresentation] = useState<{ path: string; mode: Mode; opened: boolean }>(() => ({
    path: pathname, mode: bookmark ? "expanded" : "closed", opened: bookmark,
  }));
  // The direct URL remains a full-screen bookmark. Navigating away from an
  // expanded view (including a link in a response) reveals the destination.
  if (presentation.path !== pathname) {
    setPresentation({
      path: pathname,
      mode: bookmark ? "expanded" : presentation.mode === "expanded" ? "closed" : presentation.mode,
      opened: presentation.opened || bookmark,
    });
  }
  const [leaving, setLeaving] = useState(false);
  const scope = useStorageScope();
  const sessionMatches = status === "authenticated" && session?.user?.id === actorId && !leaving;
  const authorized = sessionMatches && scope.ready && scope.userId === actorId;
  const mode = bookmark ? "expanded" : presentation.mode;
  const open = authorized && mode !== "closed";
  const modal = open && (mode === "expanded" || narrow);
  const docked = open && !modal;
  // Docking shrinks the menu to icons as a default, not a lock: it can still open over the page.
  // That is temporary, so the saved preference is untouched and returns when Copilot closes.
  if (menuOver && !docked) setMenuOver(false);
  const menuIcons = docked ? !menuOver : collapsed;
  const side = useRef<HTMLElement>(null);
  const menuToggle = useRef<HTMLButtonElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const host = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const previousOpen = useRef(false);
  const previousModal = useRef(false);
  const returnTo = useRef(V4_STUDIO_HREF);
  const active = V4_NAV.find(n => n.href === pathname || (n.href !== V4_HOME_HREF && pathname.startsWith(n.href + "/")));

  useEffect(() => setClassicChosen(false), []);
  useEffect(() => {
    if (bookmark) return;
    returnTo.current = pathname + (search.size ? "?" + search.toString() : "");
    rememberScreen(returnTo.current);
  }, [bookmark, pathname, search]);
  useEffect(() => {
    if (!authorized) return;
    if (open && (!previousOpen.current || (modal && !previousModal.current && !host.current?.contains(document.activeElement)))) {
      heading.current?.focus({ preventScroll: true });
    } else if (!open && previousOpen.current) {
      launcher.current?.focus({ preventScroll: true });
    }
    previousOpen.current = open;
    previousModal.current = modal;
  }, [authorized, open, modal]);

  useEffect(() => {
    if (!menuOver) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!side.current?.contains(event.target as Node)) setMenuOver(false);
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      setMenuOver(false);
      menuToggle.current?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOver]);

  function changeMode(next: Mode) {
    setPresentation(p => ({ ...p, mode: next, opened: p.opened || next !== "closed" }));
    if (bookmark && next !== "expanded") router.replace(returnTo.current, { scroll: false });
  }
  function openStudio(href: string) {
    // An explicit, already-confirmed handoff reveals Studio, without remounting
    // the conversation or changing the existing CV/JD consent policy.
    setPresentation(p => ({ ...p, mode: narrow ? "closed" : "docked" }));
    router.push(href);
  }
  /** Bring a finished result into view beside the docked conversation, which stays as it is. */
  function showResult(href: string) { router.push(href, { scroll: false }); }
  function onHostKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.defaultPrevented) return;
    if (event.key === "Escape") {
      event.preventDefault();
      changeMode("closed");
    } else if (modal && event.key === "Tab") {
      const items = Array.from(host.current?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])',
      ) ?? []).filter(el => el.tabIndex >= 0 && !el.closest("[inert]") && el.getClientRects().length > 0 && getComputedStyle(el).visibility === "visible");
      const first = items[0] ?? heading.current;
      const last = items.at(-1) ?? heading.current;
      if (event.shiftKey ? document.activeElement === first || document.activeElement === heading.current : document.activeElement === last) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus({ preventScroll: true });
      }
    }
  }

  return (
    <div className={`v4${menuIcons ? " v4--collapsed" : ""}${docked ? " v4--docked" : ""}${menuOver ? " v4--menu-over" : ""}${modal ? " v4--copilot-modal" : ""}`}>
      <CloudSync />
      {authorized && <>
        <aside ref={side} className="v4-side" inert={modal}
          onClick={event => { if ((event.target as Element).closest("a")) setMenuOver(false); }}
          onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setMenuOver(false); }}>
          <Link href={V4_HOME_HREF} className="v4-brand" aria-label="Orire home">
            <BrandMark size={28} /><span><b>Orire</b></span>
          </Link>
          <nav className="v4-nav" aria-label="Orire">
            {V4_NAV.map(n => (
              <Link key={n.key} href={n.href} className={`v4-navitem${n.key === active?.key ? " on" : ""}`}
                aria-current={n.key === active?.key ? "page" : undefined} aria-label={n.label} title={n.label}>
                <Icon d={n.icon} /><span className="v4-navlabel">{n.label}</span>
              </Link>
            ))}
            {CAREER_DATA_PAGE_VISIBLE && <Link href="/account/career-data" className="v4-navitem" aria-label="Career Data & Privacy" title="Career Data & Privacy"><Icon d="M12 3l8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3zM9 12l2 2 4-4" /><span className="v4-navlabel">Career Data &amp; Privacy</span></Link>}
          </nav>
          <button type="button" className="v4-signout" disabled={leaving} onClick={() => {
            setLeaving(true);
            void signOut({ callbackUrl: "/" }).catch(() => setLeaving(false));
          }}>
            <Icon d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9" />
            <span className="v4-navlabel">Sign out</span>
          </button>
          <button type="button" ref={menuToggle} className="v4-collapse" onClick={docked ? () => setMenuOver(!menuOver) : toggleCollapsed}
            aria-expanded={!menuIcons} aria-label={menuIcons ? "Expand menu" : "Collapse menu"} title={menuIcons ? "Expand menu" : "Collapse menu"}>
            <Icon d={menuIcons ? "M9 6l6 6-6 6" : "M15 6l-6 6 6 6"} /><span className="v4-navlabel">Collapse menu</span>
          </button>
        </aside>
        <main className="v4-main" aria-label={active?.label ?? "Workspace"} inert={modal}>
          <div className="v4-workspace-actions">
            <button type="button" ref={launcher} className="v4-copilot-launch" aria-expanded={open}
              aria-controls={presentation.opened ? "v4-career-copilot" : undefined} onClick={() => changeMode(open ? "closed" : "docked")}>
              <Icon d={SPARK} /> <span>Copilot</span>
            </button>
          </div>
          <V4CoverLetterDraftProvider key={scope.generation} actorId={actorId}>{children}</V4CoverLetterDraftProvider>
        </main>
        {presentation.opened && (
          <section id="v4-career-copilot" ref={host} className={`v4-copilot-host${open ? " is-open" : ""}${modal ? " is-modal" : ""}${docked ? " is-docked" : ""}`}
            role={modal ? "dialog" : "complementary"} aria-modal={modal || undefined} aria-labelledby="v4-copilot-title"
            inert={!open} hidden={!open} onKeyDown={onHostKeyDown}>
            <header className="v4-copilot-heading">
              <span className="v4-copilot-mark"><Icon d={SPARK} /></span>
              <h1 id="v4-copilot-title" ref={heading} tabIndex={-1}>Career Copilot</h1>
              <button type="button" className="v4-copilot-icon" aria-label={mode === "expanded" ? "Dock Copilot" : "Expand Copilot"} title={mode === "expanded" ? "Dock Copilot" : "Expand Copilot"}
                onClick={() => changeMode(mode === "expanded" ? "docked" : "expanded")}><Icon d={mode === "expanded" ? DOCK : EXPAND} /></button>
              <button type="button" className="v4-copilot-icon" aria-label="Close Copilot" title="Close Copilot" onClick={() => changeMode("closed")}><Icon d="M6 6l12 12M18 6L6 18" /></button>
            </header>
            <Copilot key={actorId} actorId={actorId} compact={mode !== "expanded" || narrow} visible={open} modal={modal} onOpenStudio={openStudio} onShowResult={showResult} />
          </section>
        )}
      </>}
      {!authorized && (
        <main className="v4-session-ended" aria-label="Workspace">
          <section className="v4-session-card">
            <BrandMark size={40} />
            {leaving ? <p role="status">Signing out…</p> : status === "loading" || sessionMatches ? (
              <>
                <h1>Opening your workspace</h1>
                <p role="status">Checking this sign-in before the page opens.</p>
              </>
            ) : (
              <>
                <h1>Sign in again</h1>
                <p role="status">This workspace closed because the signed-in account changed, or the session ended while the tab was idle.</p>
                <div className="v4-session-actions">
                  <button type="button" className="v4-session-secondary" onClick={() => void update()}>Check again</button>
                  <Link className="v4-session-primary" href="/">Back to Orire</Link>
                </div>
              </>
            )}
          </section>
        </main>
      )}
    </div>
  );
}
