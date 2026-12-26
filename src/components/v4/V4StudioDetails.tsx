"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { AutoTextarea } from "@/components/editor/AutoTextarea";
import type { CvFieldRef } from "@/components/templates/CvField";
import { useBulletReview } from "@/lib/ai/useBulletReview";
import { analyzeBullet } from "@/lib/cv/coach";
import { moveAt } from "@/lib/cv/reorder";
import { useCVStore } from "@/lib/store/cvStore";
import { dropEmptyEntries, fieldId } from "@/lib/v4/cvBuilder";
import { V4_PLAN_HREF } from "@/lib/v4/nav";
import { DETAILS_SECTIONS, sectionSummary, type DetailsSection } from "@/lib/v4/studio";
import { tidyWorkingCv } from "@/lib/v4/workingCv";
import { BuilderSection, type BulletsProps } from "./V4CvBuilderSections";
import "./cvBuilder.css";
import "./studioDetails.css";

const TOP_BAR = 84;
/** The Studio's one-column layout; matches the breakpoint in v4.css. */
const PHONE = "(max-width: 860px)";
const subscribe = (notify: () => void) => {
  const media = window.matchMedia(PHONE);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
};
export const useStudioPhone = () => useSyncExternalStore(subscribe, () => window.matchMedia(PHONE).matches, () => false);

/** The section on show. `jump` is a value picked on the CV, and `visit` counts picks so that picking it again returns to it. */
export interface DetailsView { section: DetailsSection; jump?: CvFieldRef; visit?: number }

const jumpFieldId = ({ section, entry, field }: CvFieldRef) => field && fieldId(entry ?? section, field);

/** Every field of the CV, one section at a time. */
export function DetailsPanel({ view, onView }: { view: DetailsView; onView: (view: DetailsView) => void }) {
  return (
    // Moving on to another field ends the pick, and with it the outline on the CV.
    <div className="v4-details" onFocus={(e) => { if (view.jump && e.target.id !== jumpFieldId(view.jump)) onView({ ...view, jump: undefined }); }}>
      <label className="v4-dt-pick">
        Section
        <select value={view.section} onChange={(e) => {
          const next = DETAILS_SECTIONS.find((s) => s.key === e.target.value);
          tidyWorkingCv();
          if (next) onView({ section: next.key });
        }}>
          {DETAILS_SECTIONS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
      </label>
      <DetailsForm view={view} />
    </div>
  );
}

function DetailsForm({ view: { section, jump, visit = 0 } }: { view: DetailsView }) {
  const target = useMemo(() => (jump ? { entryId: jump.entry, focus: jumpFieldId(jump) } : null), [jump]);
  useEffect(() => {
    const field = target?.focus ? document.getElementById(target.focus) : null;
    if (!field) return;
    field.focus({ preventScroll: true });
    const box = field.getBoundingClientRect();
    if (field.closest("dialog") || box.top < TOP_BAR || box.bottom > window.innerHeight - 24) field.scrollIntoView({ block: "center" });
  }, [target]);
  return (
    <div className="v4-cvb v4-dt">
      <div className="v4-cvb-form">
        <BuilderSection key={`${section}-${visit}`} step={section} target={target} bullets={DetailsBullets} />
      </div>
    </div>
  );
}

/** Phone: the sections below the CV. Each opens its form in a sheet. */
export function PhoneSections({ view, open, onView, onClose }: { view: DetailsView; open: boolean; onView: (view: DetailsView) => void; onClose: () => void }) {
  const working = useCVStore((s) => s.cv);
  const cv = useMemo(() => dropEmptyEntries(working), [working]);
  return (
    <div>
      <h2 className="v4-dt-title">Edit a section</h2>
      <p className="v4-muted v4-dt-lead">Tap any part of your CV, or choose a section.</p>
      <ul className="v4-dt-list">
        {DETAILS_SECTIONS.map((s) => (
          <li key={s.key}>
            <button type="button" onClick={() => onView({ section: s.key })}>
              <b>{s.label}</b><small>{sectionSummary(cv, s.key)}</small><i aria-hidden>›</i>
            </button>
          </li>
        ))}
      </ul>
      {open && <Sheet view={view} onClose={onClose} />}
    </div>
  );
}

function Sheet({ view, onClose }: { view: DetailsView; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const label = DETAILS_SECTIONS.find((s) => s.key === view.section)?.label;
  // Before the form's own effect, which focuses the picked field: opening a dialog moves focus.
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog ref={ref} className="v4-dialog v4-dt-sheet" aria-label={`Edit ${label}`} onClose={() => { tidyWorkingCv(); onClose(); }}>
      <div className="v4-dt-sheethead">
        <h2 className="v4-dt-title">{label}</h2>
        <button type="button" className="or-btn or-btn--primary" onClick={() => ref.current?.close()}>Done</button>
      </div>
      <div className="v4-dt-sheetbody"><DetailsForm view={view} /></div>
    </dialog>
  );
}

function DetailsBullets({ items, onChange }: BulletsProps) {
  return (
    <div className="v4-cvb-stack" role="group" aria-label="What you did and achieved">
      <span className="v4-hint">What you did and achieved</span>
      <ul className="v4-bullets">
        {items.map((b, i) => (
          <BulletRow key={i} value={b} onChange={(v) => onChange(items.map((x, at) => (at === i ? v : x)))} onRemove={() => onChange(items.filter((_, at) => at !== i))}
            onUp={i > 0 ? () => onChange(moveAt(items, i, -1)) : undefined} onDown={i < items.length - 1 ? () => onChange(moveAt(items, i, 1)) : undefined} />
        ))}
      </ul>
      <button type="button" className="or-btn v4-cvb-add" onClick={() => onChange([...items, ""])}>+ Add bullet</button>
    </div>
  );
}

function BulletRow({ value, onChange, onRemove, onUp, onDown }: { value: string; onChange: (v: string) => void; onRemove: () => void; onUp?: () => void; onDown?: () => void }) {
  const flags = useMemo(() => analyzeBullet(value), [value]);
  const { busy, review, err, improve, clearReview } = useBulletReview({ value, flags, onUpgrade: () => undefined });
  return (
    <li className="v4-bullet">
      <AutoTextarea value={value} onChange={(e) => onChange(e.target.value)} aria-label="Bullet" className="v4-bullet-text" />
      {flags.length > 0 && (
        <div className="v4-flags">
          {flags.map((f) => <span key={f.id} className={`v4-flag ${f.severity}`} title={f.hint}>{f.label}</span>)}
        </div>
      )}
      <div className="v4-bullet-actions">
        <button type="button" className="or-btn" onClick={() => void improve()} disabled={busy || !value.trim()}>{busy ? "Reviewing…" : "Improve"}</button>
        <button type="button" aria-label="Move bullet up" disabled={!onUp} onClick={onUp}>▲</button>
        <button type="button" aria-label="Move bullet down" disabled={!onDown} onClick={onDown}>▼</button>
        <button type="button" aria-label="Remove bullet" onClick={onRemove}>Remove</button>
      </div>
      {err && (
        <p className="v4-muted" role="status">{err} <Link href={V4_PLAN_HREF} className="v4-link">See plans</Link></p>
      )}
      {review && (
        <div className="v4-review" role="status">
          {review.issues.map((iss, i) => <p key={i}>{iss.message}</p>)}
          {review.suggestion && (
            <>
              <p className="v4-suggest">{review.suggestion}</p>
              <button type="button" className="or-btn gold" onClick={() => { onChange(review.suggestion); clearReview(); }}>Use this</button>
            </>
          )}
          <button type="button" className="or-btn" onClick={clearReview}>Dismiss</button>
        </div>
      )}
    </li>
  );
}
