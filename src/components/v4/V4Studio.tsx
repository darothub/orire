"use client";

import Link from "next/link";
import { useCallback, useMemo, useRef, useState, type MouseEvent } from "react";
import { CvFieldOpener, type CvFieldRef } from "@/components/templates/CvField";
import { ReadOnlyCvPreview } from "@/components/templates/PreviewEditing";
import { useCVStore } from "@/lib/store/cvStore";
import { useUIStore } from "@/lib/store/uiStore";
import { TEMPLATES } from "@/components/templates/registry";
import { moveAt } from "@/lib/cv/reorder";
import { blockRows, DETAILS_SECTIONS, flaggedBullets, nextBlock } from "@/lib/v4/studio";
import { useHydrated } from "@/lib/v4/useHydrated";
import { useShowChange } from "@/lib/v4/useShowChange";
import { V4_CREATE_HREF } from "@/lib/v4/nav";
import { Toggle } from "@/components/ui/Toggle";
import { V4Paper } from "./V4Paper";
import { V4CvImport } from "./V4CvImport";
import { V4ReviewResult } from "./V4ReviewResult";
import { V4StudioReview } from "./V4StudioReview";
import { DetailsPanel, PhoneSections, useStudioPhone, type DetailsView } from "./V4StudioDetails";

type MobileTab = "preview" | "blocks" | "coach";
type PanelTab = "details" | "coach";
const MOBILE_TABS: { id: MobileTab; label: string }[] = [
  { id: "preview", label: "Preview" },
  { id: "blocks", label: "Blocks" },
  { id: "coach", label: "Coach" },
];
const FEATURED_TEMPLATES = 6;

/** CV Studio: template, blocks, live editing on the paper, coach and Refine. */
export function V4Studio() {
  const hydrated = useHydrated();
  const cv = useCVStore((s) => s.cv);
  const started = useCVStore((s) => s.started);
  const templateId = useCVStore((s) => s.activeTemplate);
  const setTemplate = useCVStore((s) => s.setTemplate);
  const previewEdit = useUIStore((s) => s.previewEdit);
  const setPreviewEdit = useUIStore((s) => s.setPreviewEdit);
  const [mobileTab, setMobileTab] = useState<MobileTab>("preview");
  const [panelTab, setPanelTab] = useState<PanelTab>("details");
  const [more, setMore] = useState(false);
  const moreRef = useRef<HTMLDialogElement>(null);
  const paperRef = useRef<HTMLElement>(null);
  useShowChange(paperRef);
  const phone = useStudioPhone();
  const [details, setDetails] = useState<DetailsView>({ section: "experience" });
  const [sheet, setSheet] = useState(false);
  const canOpen = phone || previewEdit;

  const openField = useCallback((field: CvFieldRef) => {
    setPanelTab("details");
    setDetails((d) => ({ section: field.section, jump: field, visit: (d.visit ?? 0) + 1 }));
    if (phone) setSheet(true);
  }, [phone]);
  const opener = useMemo(() => (canOpen ? { open: openField, picked: details.jump?.source } : null), [canOpen, openField, details.jump]);
  /** The page is too small to type on at phone size, so a tap anywhere opens the form for that part. */
  function tapPaper(e: MouseEvent<HTMLElement>) {
    if (!phone || !(e.target instanceof Element)) return;
    const key = e.target.closest("[data-cv-section]")?.getAttribute("data-cv-section");
    const section = DETAILS_SECTIONS.find((s) => s.key === key)?.key;
    if (section) openField({ section, entry: e.target.closest("[data-cv-entry]")?.getAttribute("data-cv-entry") ?? undefined });
  }

  const featured = useMemo(() => {
    const top = TEMPLATES.slice(0, FEATURED_TEMPLATES);
    return top.some((t) => t.id === templateId) ? top : [...top.slice(0, FEATURED_TEMPLATES - 1), TEMPLATES.find((t) => t.id === templateId) ?? TEMPLATES[0]];
  }, [templateId]);

  function openMore() {
    setMore(true);
    moreRef.current?.showModal();
  }
  function closeMore() {
    setMore(false);
    moreRef.current?.close();
  }

  if (hydrated && !started) {
    return (
      <div className="v4-empty-state">
        <b>No CV yet</b>
        <p>Create a CV from scratch, or upload one to edit, refine and export it.</p>
        <div className="v4-cv-actions">
          <Link href={V4_CREATE_HREF} className="or-btn or-btn--primary">Create from scratch</Link>
          <V4CvImport />
        </div>
      </div>
    );
  }

  return (
    <div className={`v4-studio tab-${mobileTab}`}>
        <div className="v4-studio-bar">
          <div className="v4-chips" role="group" aria-label="Template">
            {featured.map((t) => (
              <button key={t.id} type="button" className={`v4-chip${t.id === templateId ? " on" : ""}`} aria-pressed={t.id === templateId} onClick={() => setTemplate(t.id)}>
                {t.name}
              </button>
            ))}
            <button type="button" className="v4-chip" onClick={openMore}>More templates</button>
          </div>
          <V4CvImport />
          <V4StudioReview />
          {!phone && <Toggle checked={previewEdit} onChange={setPreviewEdit} label="Live edit" tone="match" />}
        </div>

        <V4ReviewResult />

        <div className="v4-mtabs" role="tablist" aria-label="Studio view">
          {MOBILE_TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={mobileTab === t.id} className={mobileTab === t.id ? "on" : ""} onClick={() => setMobileTab(t.id)}>
              {t.label}
            </button>
          ))}
        </div>

        <div className="v4-studio-grid">
          <BlocksRail />
          <section ref={paperRef} className="v4-studio-paper" aria-label="CV preview">
            <CvFieldOpener.Provider value={opener}>
              {phone
                ? <div className="v4-paper-tap" onClick={tapPaper}><ReadOnlyCvPreview><V4Paper cv={cv} templateId={templateId} styled /></ReadOnlyCvPreview></div>
                : <V4Paper cv={cv} templateId={templateId} styled editing={previewEdit} />}
            </CvFieldOpener.Provider>
            {phone && <div className="v4-mobile-edit"><PhoneSections view={details} open={sheet} onView={(view) => { setDetails(view); setSheet(true); }} onClose={() => setSheet(false)} /></div>}
          </section>
          <aside className="v4-studio-side">
            <div className="v4-seg" role="tablist" aria-label="Side panel">
              {(["details", "coach"] as const).map((t) => (
                <button key={t} type="button" role="tab" aria-selected={panelTab === t} className={panelTab === t ? "on" : ""} onClick={() => setPanelTab(t)}>
                  {t === "details" ? "Details" : "Coach"}
                </button>
              ))}
            </div>
            {panelTab === "coach" ? <CoachPanel /> : !phone && <DetailsPanel view={details} onView={setDetails} />}
          </aside>
        </div>
        <div className="v4-mobile-coach"><CoachPanel /></div>

        <dialog ref={moreRef} className="v4-dialog" aria-label="All templates" onClose={() => setMore(false)}>
          {more && (
            <>
              <div className="v4-dialog-head">
                <b>All templates</b>
                <button type="button" className="or-btn" onClick={closeMore}>Close</button>
              </div>
              <ul className="v4-tpl-list">
                {TEMPLATES.map((t) => (
                  <li key={t.id}>
                    <button type="button" className={`v4-tpl${t.id === templateId ? " on" : ""}`} onClick={() => { setTemplate(t.id); closeMore(); }}>
                      <span className="v4-tpl-sw" style={{ background: t.swatch }} aria-hidden />
                      <span className="v4-tpl-name">{t.name}</span>
                      <span className="v4-tpl-blurb">{t.blurb}</span>
                      <span className={`v4-badge${t.ats ? " ats" : ""}`}>{t.ats ? "ATS" : "Design"}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </dialog>
      </div>
  );
}

function BlocksRail() {
  const cv = useCVStore((s) => s.cv);
  const setOrder = useCVStore((s) => s.setOrder);
  const toggleSection = useCVStore((s) => s.toggleSection);
  const rows = blockRows(cv);
  const next = nextBlock(cv);
  return (
    <nav className="v4-blocks" aria-label="Blocks">
      <h2>Blocks</h2>
      <ul>
        {rows.map((r) => (
          <li key={r.key} className={r.visible ? "" : "off"}>
            <label className="v4-block-name">
              <input type="checkbox" checked={r.visible} onChange={() => toggleSection(r.key)} />
              <span className="v4-block-label">{r.label}</span>
              {r.key === next && <em className="v4-block-next" title="The next section to fill in">Fill in next</em>}
            </label>
            {r.visible && (
              <span className="v4-block-move">
                <button type="button" aria-label={`Move ${r.label} up`} disabled={r.index === 0} onClick={() => setOrder(moveAt(cv.order, r.index, -1))}>▲</button>
                <button type="button" aria-label={`Move ${r.label} down`} disabled={r.index === cv.order.length - 1} onClick={() => setOrder(moveAt(cv.order, r.index, 1))}>▼</button>
              </span>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}

function CoachPanel() {
  const cv = useCVStore((s) => s.cv);
  const flagged = useMemo(() => flaggedBullets(cv), [cv]);
  if (flagged.length === 0) return <p className="v4-muted">No weak bullets found. Nice.</p>;
  return (
    <ul className="v4-coach">
      {flagged.map((f) => (
        <li key={`${f.id}-${f.index}`}>
          <b>{f.roleLabel}</b>
          <p>{f.text}</p>
          <div className="v4-flags">{f.flags.map((x) => <span key={x.id} className={`v4-flag ${x.severity}`} title={x.hint}>{x.label}</span>)}</div>
        </li>
      ))}
    </ul>
  );
}
