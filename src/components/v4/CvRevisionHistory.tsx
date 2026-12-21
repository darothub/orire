"use client";

import { useMemo, useRef, useState } from "react";
import { useCVStore } from "@/lib/store/cvStore";
import { useSyncStore } from "@/lib/store/syncStore";
import { useLibraryStore } from "@/lib/store/libraryStore";
import { getStorageScopeState } from "@/lib/store/applyStorageScope";
import { sameCvContent, sameResourceRef, type CvContent, type CvResource, type CvResourceRef, type RevisionDetail, type RevisionMetadata } from "@/lib/v4/cvResource";
import { adoptStudioResource, currentScope, fetchCvHistory, fetchCvResource, fetchCvRevision, restoreSelection, studioUnchanged } from "@/lib/v4/cvResourceClient";
import { revisionChanges, restoreSelectedChanges } from "@/lib/v4/revisionSelection";
import "./revisionHistory.css";

type Working = CvContent & { expected: CvResourceRef };
type Props = {
  source: "studio" | "copilot";
  working: Working | null;
  getWorking: () => Working | null;
  className?: string;
  disabled?: boolean;
  iconOnly?: boolean;
  conversationId?: string;
  onBusyChange?: (busy: boolean) => void;
  onRestored?: (resource: CvResource, linked: boolean) => void;
};
const operationLabel = (revision: RevisionMetadata) => ({
  edit: revision.source === "studio" ? "Studio edit" : "Copilot edit",
  undo: "Undo", redo: "Redo", restore: "Selective restoration",
}[revision.operation] ?? "Saved change");
const sectionLabel = (value: string) => value === "basics" ? "Profile & contact" : value === "order" ? "Section order" : value[0].toUpperCase() + value.slice(1);
const time = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** The same private document timeline and approval UI on both surfaces. */
export function CvRevisionHistory({ source, working, getWorking, className = "v4-chip", disabled, iconOnly, conversationId, onBusyChange, onRestored }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef(0);
  const inFlight = useRef(false);
  const [remote, setRemote] = useState<CvResource | null>(null);
  const [rows, setRows] = useState<RevisionMetadata[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState<RevisionDetail | null>(null);
  const [picks, setPicks] = useState<number[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const studioBinding = useCVStore(s => s.cloudBinding);
  const studioData = useCVStore(s => s.cv);
  const studioTemplate = useCVStore(s => s.activeTemplate);
  const status = useSyncStore(s => s.status);
  const active = !!remote && studioBinding?.id === remote.id;
  const synchronized = !!remote && !!working && sameResourceRef(working.expected, remote) && sameCvContent(working, remote) &&
    (source !== "studio" || active) && (!active || sameResourceRef(studioBinding, remote) &&
      sameCvContent({ data: studioData, template: studioTemplate }, remote) && status !== "saving");
  const changes = useMemo(() => selected && remote ? revisionChanges(selected.before, selected.after, { data: remote.data, template: remote.template }) : [], [selected, remote]);
  const planValid = useMemo(() => !!selected && !!remote && !!restoreSelectedChanges(selected.before, selected.after,
    { data: remote.data, template: remote.template }, picks), [selected, remote, picks]);

  function clearDetail() {
    setSelected(null); setPicks([]); setError("");
  }
  async function load(id: string, before?: string) {
    if (inFlight.current) return;
    const generation = ++request.current;
    const scope = getStorageScopeState();
    inFlight.current = true;
    setLoading(true); setError("");
    try {
      const [page, latest] = await Promise.all([fetchCvHistory(id, before), before ? Promise.resolve(null) : fetchCvResource(id)]);
      if (request.current !== generation || !currentScope(scope) || !dialog.current?.open) return;
      if (!before) {
        if (!latest) throw new Error("Missing CV");
        setRemote(latest);
      }
      setRows(old => before ? [...old, ...page.revisions.filter(row => !old.some(r => r.id === row.id))] : page.revisions);
      setCursor(page.nextCursor);
    } catch {
      if (request.current === generation && currentScope(scope)) setError("Could not load revision history. Please retry.");
    } finally {
      if (request.current === generation) { inFlight.current = false; setLoading(false); }
    }
  }
  function open() {
    if (!working || disabled || dialog.current?.open) return;
    setRemote(null); setRows([]); setCursor(null); clearDetail(); setNotice("");
    dialog.current?.showModal();
    void load(working.expected.id);
  }
  async function openRevision(row: RevisionMetadata) {
    if (!remote || inFlight.current) return;
    const generation = ++request.current;
    const scope = getStorageScopeState();
    inFlight.current = true;
    setLoading(true); clearDetail(); setNotice("");
    try {
      const { revision } = await fetchCvRevision(remote.id, row.id);
      if (request.current === generation && currentScope(scope) && dialog.current?.open) setSelected(revision);
    } catch {
      if (request.current === generation && currentScope(scope)) setError("Could not load this revision. Try again.");
    } finally {
      if (request.current === generation) { inFlight.current = false; setLoading(false); }
    }
  }
  function close() {
    if (!saving) { dialog.current?.close(); onClose(); }
  }
  function onClose() {
    if (dialog.current?.open) return;
    ++request.current; inFlight.current = false; setLoading(false);
    setRemote(null); setRows([]); setCursor(null); clearDetail(); setNotice("");
  }
  async function apply() {
    if (!selected || !remote || !picks.length || !planValid || inFlight.current) return;
    const scope = getStorageScopeState();
    const latest = getWorking();
    const studio = useCVStore.getState();
    const linked = studio.cloudBinding?.id === remote.id;
    if (!currentScope(scope) || !latest || !sameResourceRef(latest.expected, remote) || !sameCvContent(latest, remote) ||
      source === "studio" && !linked || linked && (!sameResourceRef(studio.cloudBinding, remote) ||
        !sameCvContent({ data: studio.cv, template: studio.activeTemplate }, remote) || useSyncStore.getState().status === "saving")) {
      return setError("The CV has unsaved or newer changes. Save or reopen it before restoring.");
    }
    const expected = { id: remote.id, updatedAt: remote.updatedAt };
    inFlight.current = true; setSaving(true); setError(""); setNotice("");
    onBusyChange?.(true);
    if (linked) useSyncStore.getState().setStatus("saving");
    try {
      const result = await restoreSelection(expected, selected.id, picks, linked, source, conversationId);
      if (!currentScope(scope)) return;
      if (!result.ok) {
        if (linked) useSyncStore.getState().setStatus("error");
        return setError("The CV or selected changes no longer match. Nothing was restored. Reopen the latest CV and try again.");
      }
      const current = getWorking();
      const sameDraft = !!current && sameResourceRef(current.expected, expected) && sameCvContent(current, remote);
      const adopted = linked && studioUnchanged(studio);
      if (adopted) adoptStudioResource(result.resource);
      else {
        if (linked) useSyncStore.getState().setStatus("error");
        void useLibraryStore.getState().refreshFromCloud();
      }
      if (sameDraft && (!linked || adopted)) onRestored?.(result.resource, adopted);
      setRemote(result.resource); clearDetail();
      setNotice(sameDraft && (!linked || adopted)
        ? "Selected changes restored. Your other CV edits are unchanged."
        : "Selected changes were saved. Your newer local edits were preserved; reopen the saved CV before continuing.");
    } catch {
      if (currentScope(scope)) {
        if (linked) useSyncStore.getState().setStatus("error");
        setError("Could not confirm the restoration. Reopen the saved CV before retrying.");
      }
    } finally {
      inFlight.current = false; setSaving(false); onBusyChange?.(false);
    }
    if (currentScope(scope) && dialog.current?.open) void load(expected.id);
  }
  return <>
    <button className={className + " cv-history-trigger"} type="button" disabled={!working || disabled}
      aria-label="Revision history" title={working ? "Revision history" : "Save a CV to see revision history"} onClick={open}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 12a9 9 0 1 1 2.6 6.4M3 5v7h7M12 7v5l3 2" />
      </svg>{!iconOnly && "Revision history"}
    </button>
    <dialog ref={dialog} className="v4-dialog cv-history-dialog" aria-label="CV revision history"
      onClose={onClose} onCancel={e => { if (inFlight.current && saving) e.preventDefault(); }} onKeyDown={e => e.stopPropagation()}>
      <header className="cv-history-head">
        <div><h2>Revision history</h2>{remote && <p>{remote.title}</p>}</div>
        <button type="button" className="or-btn" onClick={close} disabled={saving}>Close</button>
      </header>
      {notice && <p className="cv-history-notice" role="status">{notice}</p>}
      {error && <p className="cv-history-error" role="alert">{error}</p>}
      {!synchronized && remote && <p className="cv-history-notice">Save or reopen the latest CV before restoring changes. History is still available.</p>}
      {selected ? <>
        <button type="button" className="v4-chip cv-history-back" onClick={clearDetail} disabled={saving}>← All revisions</button>
        <div className="cv-history-detail-head"><h3>{operationLabel(selected)}</h3><span>{time(selected.createdAt)}</span></div>
        <p className="cv-history-description">Choose the changes to reverse. Changes made later are kept unless they conflict with the selected content.</p>
        <div className="cv-history-changes" role="group" aria-label="Changes in this revision">
          {changes.map(change => <label key={change.id} className={"cv-history-change" + (!change.available ? " unavailable" : "")}>
            <div className="cv-history-change-head">
              <input type="checkbox" checked={picks.includes(change.id)} disabled={!change.available || !synchronized || saving}
                onChange={event => setPicks(old => event.target.checked ? [...old, change.id] : old.filter(id => id !== change.id))} />
              <b>{change.label}</b>
            </div>
            <div className="cv-history-diff">
              <div><small>Recorded after</small><p>{change.current}</p></div>
              <div><small>Restore to</small><p>{change.restored}</p></div>
            </div>
            {!change.available && <small className="cv-history-conflict">Changed since this revision or already restored.</small>}
          </label>)}
          {!changes.length && <p className="cv-history-description">This revision has no selectable content changes.</p>}
        </div>
        <footer className="cv-history-actions">
          <button type="button" className="v4-chip" disabled={saving || !synchronized || !changes.some(c => c.available)}
            onClick={() => setPicks(picks.length ? [] : changes.filter(c => c.available).map(c => c.id).slice(0, 1000))}>{picks.length ? "Clear selection" : "Select available"}</button>
          <button type="button" className="or-btn or-btn--primary" disabled={!synchronized || !planValid || saving || !picks.length || picks.length > 1000}
            onClick={() => void apply()}>{saving ? "Restoring…" : "Restore selected (" + picks.length + ")"}</button>
        </footer>
        {!!picks.length && !planValid && <p className="cv-history-description">These changes cannot be restored together safely. Select fewer changes.</p>}
      </> : <>
        <div className="cv-history-list" aria-label="Saved revisions">
          {rows.map(row => <button key={row.id} type="button" className="cv-history-row" disabled={loading || saving} onClick={() => void openRevision(row)}>
            <span className="cv-history-row-icon" aria-hidden="true">{row.operation === "undo" ? "↶" : row.operation === "redo" ? "↷" : "↺"}</span>
            <span><b>{operationLabel(row)}</b><small>{row.changedSections.map(sectionLabel).join(" · ")}</small></span>
            <span className="cv-history-row-time">{time(row.createdAt)} <span aria-hidden="true">›</span></span>
          </button>)}
          {loading && <p role="status" className="cv-history-description">Loading revision history…</p>}
          {!loading && !rows.length && !error && <p className="cv-history-description">No saved changes yet. Future edits will appear here.</p>}
        </div>
        {error && working && !loading && <button type="button" className="v4-chip" onClick={() => void load(remote?.id ?? working.expected.id)}>Retry history</button>}
        {cursor && remote && <button type="button" className="v4-chip" disabled={loading} onClick={() => void load(remote.id, cursor)}>Load older revisions</button>}
      </>}
    </dialog>
  </>;
}

/** Available throughout CV Studio, including its non-AI tools. */
export function StudioRevisionHistory() {
  const binding = useCVStore(s => s.cloudBinding);
  const cv = useCVStore(s => s.cv);
  const template = useCVStore(s => s.activeTemplate);
  const started = useCVStore(s => s.started);
  return <CvRevisionHistory source="studio" working={binding && started ? { expected: binding, data: cv, template } : null}
    getWorking={() => { const s = useCVStore.getState(); return s.started && s.cloudBinding ? { expected: s.cloudBinding, data: s.cv, template: s.activeTemplate } : null; }} />;
}
