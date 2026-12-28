"use client";

import { useEffect, useState } from "react";
import { CopilotCard } from "@/components/ui/CopilotCard";
import { Diff } from "@/components/ui/Diff";
import { V4Paper } from "@/components/v4/V4Paper";
import type { ChatRecord } from "@/lib/occ/chatRecord";
import { useLibraryStore } from "@/lib/store/libraryStore";
import { fetchSavedChange } from "@/lib/v4/cvResourceClient";
import type { CvContent } from "@/lib/v4/cvResource";

const Spark = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="var(--or-violet)" strokeWidth="2" aria-hidden>
    <path d="M12 2l2.4 7.4H22l-6 4.5 2.3 7.1L12 16.5 5.7 21l2.3-7.1-6-4.5h7.6z" />
  </svg>
);

function Paper({ label, content }: { label: string; content: CvContent }) {
  const [large, setLarge] = useState(false);
  return (
    <button type="button" className={`occ4-record-cv${large ? " large" : ""}`} aria-expanded={large}
      aria-label={`${large ? "Shrink" : "Enlarge"} ${label.toLowerCase()}`} onClick={() => setLarge(v => !v)}>
      <span className="occ4-record-paper" aria-hidden><V4Paper key={String(large)} cv={content.data} templateId={content.template} maxHeight={large ? undefined : 150} inert /></span>
      <small>{label}</small>
    </button>
  );
}

/** The CV as it was before and after one saved change, redrawn from that CV's own history. */
function SavedChangeImages({ id, savedAt, undo }: { id: string; savedAt: string; undo: boolean }) {
  const [change, setChange] = useState<{ before: CvContent; after: CvContent } | "gone" | "failed" | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    fetchSavedChange(id, savedAt).then(found => { if (live) setChange(found ?? "gone"); }, () => { if (live) setChange("failed"); });
    return () => { live = false; };
  }, [id, savedAt, attempt]);
  if (change === null) return <p className="occ4-disclaimer">Loading the CV images…</p>;
  if (change === "gone") return <p className="occ4-disclaimer">The CV images aren’t available because that CV was deleted.</p>;
  if (change === "failed") return <p className="occ4-disclaimer">Couldn’t load the CV images. <button type="button" className="occ4-chip" onClick={() => { setChange(null); setAttempt(n => n + 1); }}>Retry</button></p>;
  return <div className="occ4-record-cvs">
    <Paper label={undo ? "Before restoring" : "CV before"} content={change.before} />
    <Paper label={undo ? "After restoring" : "CV after"} content={change.after} />
  </div>;
}

function ChosenCv({ id }: { id: string }) {
  const saved = useLibraryStore(s => s.versions.find(v => v.id === id));
  return saved ? <div className="occ4-record-cvs"><Paper label="CV as it is now" content={{ data: saved.cv, template: saved.template }} /></div> : null;
}

/**
 * One saved step of the conversation: what was suggested, or what the user decided.
 * It is the same card live and after a reload, and it has no action that changes a CV.
 */
export function Occ4Record({ record }: { record: ChatRecord }) {
  const { kind, changes, cv } = record;
  const decided = kind === "approved" || kind === "declined";
  const list = changes.map((c, i) => (
    <div className="occ4-rec" key={i}>
      <div className="occ4-rec-head"><span className="occ4-number">{i + 1}</span><b>{c.label}</b></div>
      {c.note && <p className="occ4-rec-sug">{c.note}</p>}
      {(c.before || c.after) && <Diff heading={kind === "suggested" ? "Suggested edit" : "Change"} grounded={false} oldText={c.before || "Empty"} newText={c.after || "Removed"} />}
    </div>
  ));
  return (
    <CopilotCard title={record.title} icon={<Spark />} tag={decided ? kind === "approved" ? "Approved" : "Declined" : undefined}>
      <div className="occ4-record" data-record={kind}>
        {cv?.savedAt ? <SavedChangeImages id={cv.id} savedAt={cv.savedAt} undo={kind === "undone" || kind === "redone"} /> : kind === "cv" && cv ? <ChosenCv id={cv.id} /> : null}
        {list.length > 0 && (kind === "suggested" || kind === "compared" ? list
          : <details open={!cv?.savedAt}><summary>{changes.length === 1 ? "See the change" : `See the ${changes.length} changes`}</summary>{list}</details>)}
        {!!record.more && <p className="occ4-disclaimer">{record.more} more {record.more === 1 ? "change was" : "changes were"} too long to keep in the chat.</p>}
        {!!record.skipped?.length && <p className="occ4-advice-summary">You skipped: {record.skipped.join("; ")}.</p>}
        {record.status && <p className="occ4-advice-summary">{record.status}</p>}
      </div>
    </CopilotCard>
  );
}
