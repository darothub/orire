"use client";

import { SavedComparison, type SavedDoc } from "./Occ4Versions";
import { CopilotCard } from "@/components/ui/CopilotCard";
import { useState } from "react";
import Link from "next/link";
import { V4_LIBRARY_HREF } from "@/lib/v4/nav";
import { filterVersions, filterCounts, LIBRARY_FILTERS, versionTags, type LibraryFilter } from "@/lib/v4/library";
import { getTemplateInfo } from "@/lib/templates/catalog";
import { Button } from "@/components/ui/Button";

const Spark = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="var(--or-violet)" strokeWidth="2" aria-hidden>
    <path d="M12 2l2.4 7.4H22l-6 4.5 2.3 7.1L12 16.5 5.7 21l2.3-7.1-6-4.5h7.6z" />
  </svg>
);

/**
 * Your saved CV library, in chat. Opening a version loads it as the working
 * draft for this conversation (via onOpen) — the saved copy is untouched until
 * you save again. Closes the Save → retrieve loop.
 */
export function Occ4Library({ docs, activeId, onOpen }: { docs: SavedDoc[]; activeId: string | null; onOpen: (doc: SavedDoc) => void }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<LibraryFilter>("all");
  const rows = docs.map(d => ({ ...d, saved: d, name: d.title, company: d.company ?? "", shareToken: d.shared ? "shared" : undefined, lastExportedAt: d.lastExportedAt ? Date.parse(d.lastExportedAt) : undefined }));
  const shown = filterVersions(rows, { query, filter, activeId, templateName: id => getTemplateInfo(id)?.name ?? id });
  const counts = filterCounts(rows, activeId);
  return (
    <CopilotCard title="Your CV library" icon={<Spark />}>
      <SavedComparison docs={docs} />
      {docs.length > 0 && <div className="occ4-library-filters"><label>Search versions or companies<input type="search" value={query} onChange={e => setQuery(e.target.value)} /></label><div className="occ4-chiprow" role="group" aria-label="Filter versions">{LIBRARY_FILTERS.map(f => <button key={f.id} type="button" className="occ4-chip" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label} {counts[f.id]}</button>)}</div></div>}
      {docs.length === 0 ? (
        <p className="occ4-advice-summary">
          No saved CVs yet. Build one in the editor, or save a tailored draft from a conversation, and it&rsquo;ll
          show up here.
        </p>
      ) : (
        <div className="occ4-lib">
          {shown.length === 0 && <p>No matching versions.</p>}
          {shown.map((d) => (
            <div className="occ4-lib-row" key={d.id}>
              <div className="occ4-lib-meta">
                <b>{d.title}</b>
                <span>
                  {[d.company, getTemplateInfo(d.template)?.name ?? d.template].filter(Boolean).join(" · ")}
                  {" · "}
                  {new Date(d.updatedAt).toLocaleDateString()}
                </span>
                <span>{versionTags(d, activeId).map(t => t.label).join(" · ")}</span>
              </div>
              <Button variant="ghost" size="sm" onClick={() => onOpen(d.saved)}>Open</Button>
            </div>
          ))}
        </div>
      )}
      <Link href={V4_LIBRARY_HREF} className="occ4-pv-toggle">Manage versions in Studio</Link>
      <p className="occ4-disclaimer">
        Opening a version loads it as your working draft here — your saved copy stays untouched until you save
        again.
      </p>
    </CopilotCard>
  );
}
