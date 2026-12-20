"use client";

import { useRef, useState } from "react";
import { CopilotCard } from "@/components/ui/CopilotCard";
import { Button } from "@/components/ui/Button";
import { PAGE_MODES, type PageMode } from "@/lib/cv/page";
import type { ExportFormat, ExportMessage } from "@/lib/v4/exportRun";

export type DraftExportOptions = { format: ExportFormat; name: string; company: string; mode: PageMode; embedData: boolean; saveCopy: boolean };

export function Occ4Export({ name, onDownload, onCopy }: { name: string; onDownload: (options: DraftExportOptions) => Promise<ExportMessage>; onCopy: () => Promise<boolean> }) {
  const [fileName, setFileName] = useState(name);
  const [company, setCompany] = useState("");
  const [mode, setMode] = useState<PageMode>("paged");
  const [embedData, setEmbedData] = useState(false);
  const [saveCopy, setSaveCopy] = useState(false);
  const [busy, setBusy] = useState<ExportFormat | "copy" | null>(null);
  const [message, setMessage] = useState<ExportMessage | null>(null);
  const lock = useRef(false);
  async function run(kind: ExportFormat | "copy") {
    if (lock.current) return;
    lock.current = true; setBusy(kind); setMessage(null);
    try {
      setMessage(kind === "copy" ? await onCopy() ? { kind: "ok", text: "Plain text copied." } : { kind: "err", text: "Couldn’t copy the current CV." }
        : await onDownload({ format: kind, name: fileName.trim() || name, company, mode, embedData, saveCopy }));
    } catch { setMessage({ kind: "err", text: "That export didn't complete — try again." }); }
    finally { lock.current = false; setBusy(null); }
  }
  return <CopilotCard title="Export" icon={<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5" /></svg>}>
    <p className="occ4-advice-summary">Download this working draft using your plan allowance. Copying text is free.</p>
    <div className="occ4-export-settings">
      <label>File name<input value={fileName} maxLength={200} disabled={!!busy} onChange={e => setFileName(e.target.value)} /></label>
      <label>PDF page layout<select value={mode} disabled={!!busy} onChange={e => setMode(e.target.value as PageMode)}>{PAGE_MODES.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}</select></label>
      <label><span><input type="checkbox" checked={embedData} disabled={!!busy} onChange={e => setEmbedData(e.target.checked)} /> Include re-import data in PDF</span></label>
      <p className="occ4-disclaimer">When enabled, the full structured CV travels inside the PDF.</p>
      <label><span><input type="checkbox" checked={saveCopy} disabled={!!busy} onChange={e => setSaveCopy(e.target.checked)} /> Save a private copy in my library</span></label>
      {saveCopy && <label>Company (optional)<input value={company} maxLength={120} disabled={!!busy} onChange={e => setCompany(e.target.value)} /></label>}
    </div>
    <div className="occ4-export-actions">
      {([['pdf','PDF'],['docx','Word (.docx)'],['txt','Text (.txt)'],['copy','Copy as text']] as const).map(([kind,label]) => <Button key={kind} variant={kind === "pdf" ? "gold" : "ghost"} size="sm" disabled={!!busy} onClick={() => void run(kind)}>{busy === kind ? "Working…" : label}</Button>)}
    </div>
    {message && <p role="status" className="occ4-disclaimer" style={message.kind === "err" ? { color: "var(--or-gap)" } : undefined}>{message.text}</p>}
    <p className="occ4-disclaimer">PDF retains your template; Word uses a clean single column. Saving a private copy never replaces the Studio CV.</p>
  </CopilotCard>;
}
