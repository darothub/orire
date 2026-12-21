"use client";

import { createContext, useState } from "react";
import { Diff } from "@/components/ui/Diff";
import { scopedEditPreviews } from "@/lib/v4/scopedEditPreview";
import type { CvEdit } from "@/lib/v4/structuredCvEdit";
import { versionChanges } from "@/lib/v4/copilotEdits";
import type { CVData } from "@/lib/cv/schema";

export type SavedDoc = {
  id: string;
  title: string;
  company: string | null;
  template: string;
  data: CVData;
  baseline?: CVData | null;
  shared?: boolean;
  updatedAt: string;
};

// Rich cards are retained in snapshots. Consult the current draft on undo.
export const LiveDraft = createContext<CVData | null>(null);

export function VersionDiff({ before, after, edit }: { before: CVData; after: CVData; edit?: CvEdit }) {
  const scoped = edit && scopedEditPreviews(before, after, edit);
  const changes = scoped ?? versionChanges(before, after);
  if (!changes.length) return <p className="occ4-advice-summary">These CVs have the same content.</p>;
  return <div className="occ4-version-diff">{changes.map((c, i) => (
    <Diff key={c.label + ":" + i} heading={c.label} grounded={false} oldText={c.oldText || (scoped ? "Not present" : "Empty")} newText={c.newText || (scoped ? "Removed" : "Empty")} />
  ))}</div>;
}

export function SavedComparison({ docs }: { docs: SavedDoc[] }) {
  const [left, setLeft] = useState(1);
  const [right, setRight] = useState(0);
  if (docs.length < 2) return null;
  return (
    <details className="occ4-versions">
      <summary>Compare saved versions</summary>
      {(["Before", "After"] as const).map((label, i) => (
        <label key={label}>{label}
          <select value={i ? right : left} onChange={e => (i ? setRight : setLeft)(Number(e.target.value))}>
            {docs.map((d, index) => <option key={d.id} value={index}>{index + 1}. {d.title} · {new Date(d.updatedAt).toLocaleString()}</option>)}
          </select>
        </label>
      ))}
      {left === right ? <p>Choose two different versions.</p> : <VersionDiff before={docs[left].data} after={docs[right].data} />}
    </details>
  );
}
