"use client";

import { useEffect } from "react";
import { V4Paper } from "@/components/v4/V4Paper";
import type { CVData } from "@/lib/cv/schema";
import { timeAgo } from "@/lib/home/homeStats";
import { useCVStore } from "@/lib/store/cvStore";
import { useLibraryStore } from "@/lib/store/libraryStore";

/** Thumbnails are full template renders, so older CVs are left to the library page. */
const SHOWN = 8;

/**
 * Saved CVs as thumbnails, the active one first. Shown when a request needs a CV and
 * none is attached. Choosing one makes it active in Copilot and in CV Studio.
 */
export function Occ4CvPicker({ active, replacing, disabled, onActive, onChoose, onLibrary }: {
  active: { title: string; cv: CVData; template: string } | null;
  /** The chat holds an unsaved CV, and choosing another one now replaces it. */
  replacing: boolean;
  disabled: boolean;
  onActive: () => void;
  onChoose: (id: string) => void;
  onLibrary: () => void;
}) {
  const versions = useLibraryStore(s => s.versions);
  const cloud = useLibraryStore(s => s.cloud);
  const refresh = useLibraryStore(s => s.refreshFromCloud);
  const activeId = useCVStore(s => s.cloudBinding?.id);
  useEffect(() => { if (cloud) void refresh(); }, [cloud, refresh]);

  const saved = versions.filter(v => !active || v.id !== activeId).sort((a, b) => b.updatedAt - a.updatedAt);
  const shown = saved.slice(0, SHOWN);
  const verb = replacing ? "Replace chat CV with" : "Use";
  return (
    <div className="occ4-cvs" role="group" aria-label="Choose a CV">
      {active && (
        <button type="button" className="occ4-cv on" disabled={disabled} onClick={onActive}
          aria-label={`${verb} active Studio CV: ${active.title}`}>
          <span className="occ4-cv-paper" aria-hidden><V4Paper cv={active.cv} templateId={active.template} maxHeight={104} inert /></span>
          <b>{active.title}</b>
          <small>Active in Studio</small>
        </button>
      )}
      {shown.map(v => (
        <button type="button" className="occ4-cv" key={v.id} disabled={disabled} onClick={() => onChoose(v.id)}
          aria-label={`${verb} ${v.name}${v.company ? `, ${v.company}` : ""}`}>
          <span className="occ4-cv-paper" aria-hidden><V4Paper cv={v.cv} templateId={v.template} maxHeight={104} inert /></span>
          <b>{v.name}</b>
          <small>{v.company || `Edited ${timeAgo(v.updatedAt)}`}</small>
        </button>
      ))}
      {saved.length > shown.length && (
        <button type="button" className="occ4-cv occ4-cv-more" disabled={disabled} onClick={onLibrary}>
          See all {versions.length} in the Version library
        </button>
      )}
    </div>
  );
}
