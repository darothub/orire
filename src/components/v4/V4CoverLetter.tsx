"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CoverLetterSheet } from "@/components/ai/CoverLetterSheet";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useCVStore } from "@/lib/store/cvStore";
import { useTargetStore } from "@/lib/store/targetStore";
import { usePlanStore } from "@/lib/store/planStore";
import { allowCoverLetter } from "@/lib/plan/plan";
import { getTemplateInfo } from "@/lib/templates/catalog";
import { getStorageScopeState } from "@/lib/store/applyStorageScope";
import { currentScope } from "@/lib/v4/cvResourceClient";
import { V4_PLAN_HREF, V4_STUDIO_HREF } from "@/lib/v4/nav";
import { exportCoverLetterToPDF } from "@/lib/export/coverLetterPdf";
import { fetchForActor } from "@/shared/requestActor";
import type { CoverLetterTone } from "@/lib/ai/coverLetter";
import type { CoverLetter } from "@/lib/cv/coverLetter";
import { StudioWorkspaceJob } from "./StudioWorkspaceJob";
import { useV4CoverLetterDraft, type LetterDraft } from "./V4CoverLetterDraftProvider";

const TONES: { id: CoverLetterTone; label: string }[] = [
  { id: "professional", label: "Professional" },
  { id: "warm", label: "Warm" },
  { id: "confident", label: "Confident" },
  { id: "concise", label: "Concise" },
];

function LetterPreview({ draft }: { draft: LetterDraft }) {
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const measure = () => element.style.setProperty("--letter-scale", String(Math.min(1, element.clientWidth / 794)));
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, []);
  return <div ref={frame} className="v4-letter-paper" aria-label="Cover letter preview">
    <CoverLetterSheet letter={draft.letter} cv={draft.cv} templateId={draft.templateId} />
  </div>;
}

function LetterEditor({ draft, disabled, edit }: { draft: LetterDraft; disabled: boolean; edit: (update: (letter: CoverLetter) => CoverLetter) => void }) {
  const letter = draft.letter;
  const meta = (patch: Partial<CoverLetter["meta"]>) => edit(l => ({ ...l, meta: { ...l.meta, ...patch } }));
  const move = (index: number, direction: -1 | 1) => edit(l => {
    const next = index + direction;
    if (next < 0 || next >= l.body.length) return l;
    const body = [...l.body];
    [body[index], body[next]] = [body[next], body[index]];
    return { ...l, body };
  });
  return (
    <fieldset className="v4-form v4-letter-fields" disabled={disabled}>
      <legend className="v4-letter-legend">Letter text</legend>
      <div className="v4-fields">
        <label>Role<input value={letter.meta.role} onChange={e => meta({ role: e.target.value })} /></label>
        <label>Company<input value={letter.meta.company} onChange={e => meta({ company: e.target.value })} /></label>
      </div>
      <label>Hiring manager (optional)<input value={letter.meta.hiringManager ?? ""} onChange={e => meta({ hiringManager: e.target.value || undefined })} /></label>
      <label>Opening<textarea rows={4} value={letter.opening} onChange={e => edit(l => ({ ...l, opening: e.target.value }))} /></label>
      {letter.body.map((paragraph, i) => <div key={i} className="v4-letter-paragraph">
        <label>Paragraph {i + 1}<textarea rows={5} value={paragraph} onChange={e => edit(l => ({ ...l, body: l.body.map((p, j) => i === j ? e.target.value : p) }))} /></label>
        <div className="v4-letter-row">
          <Button size="sm" variant="ghost" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move paragraph ${i + 1} up`}>↑</Button>
          <Button size="sm" variant="ghost" disabled={i === letter.body.length - 1} onClick={() => move(i, 1)} aria-label={`Move paragraph ${i + 1} down`}>↓</Button>
          <Button size="sm" variant="ghost" onClick={() => edit(l => ({ ...l, body: l.body.filter((_, j) => j !== i) }))} aria-label={`Remove paragraph ${i + 1}`}>Remove</Button>
        </div>
      </div>)}
      <Button variant="ghost" onClick={() => edit(l => ({ ...l, body: [...l.body, ""] }))}>Add paragraph</Button>
      <label>Closing<textarea rows={3} value={letter.closing} onChange={e => edit(l => ({ ...l, closing: e.target.value }))} /></label>
      <label>Sign-off<input value={letter.signoff} onChange={e => edit(l => ({ ...l, signoff: e.target.value }))} /></label>
    </fieldset>
  );
}

export function V4CoverLetter() {
  const cv = useCVStore(s => s.cv);
  const started = useCVStore(s => s.started);
  const binding = useCVStore(s => s.cloudBinding);
  const templateId = useCVStore(s => s.activeTemplate);
  const job = useTargetStore(s => s.jd);
  const setJob = useTargetStore(s => s.setJd);
  const plan = usePlanStore(s => s.plan);
  const planReady = usePlanStore(s => s.serverActive);
  const { draft, tone, setTone, running, error, generate, edit } = useV4CoverLetterDraft();
  const [confirming, setConfirming] = useState(false);
  const [preview, setPreview] = useState(false);
  const [editingBrief, setEditingBrief] = useState(false);
  const [exporting, setExporting] = useState(false);
  const exportingLock = useRef(false);
  const [exportMessage, setExportMessage] = useState("");
  const allowed = planReady && allowCoverLetter(plan);
  const ready = started && binding !== undefined && !!cv.basics.fullName.trim() && !!job.trim();
  const busy = running || exporting;
  const showBrief = !draft || editingBrief;
  // Never silently re-address an existing letter when the Studio context changes.
  const sourceChanged = !!draft && (draft.cv !== cv || draft.templateId !== templateId || draft.jobDescription !== job.trim());
  const words = draft ? [draft.letter.opening, ...draft.letter.body, draft.letter.closing, draft.letter.signoff]
    .join(" ").split(/\s+/).filter(Boolean).length : 0;

  async function download() {
    if (!draft || busy || !allowed || exportingLock.current) return;
    const scope = getStorageScopeState();
    if (!currentScope(scope)) return;
    exportingLock.current = true;
    setExporting(true);
    setExportMessage("");
    try {
      const response = await fetchForActor(scope.userId, "/api/auth/verify/status", { cache: "no-store" });
      const account = await response.json();
      if (!currentScope(scope)) return;
      if (!response.ok || !account.signedIn || !account.verified) {
        setExportMessage("Verify your email before downloading your letter.");
        return;
      }
      const { fullName, title, email, phone, location } = draft.cv.basics;
      const contact = [email, phone, location].filter(Boolean).join(" · ");
      const ok = await exportCoverLetterToPDF(
        `${fullName || "cover"}-cover-letter`, draft.letter, fullName, title, contact, () => currentScope(scope),
      );
      if (currentScope(scope)) setExportMessage(ok ? "PDF downloaded." : "Could not create the PDF. Try again.");
    } catch {
      if (currentScope(scope)) setExportMessage("Could not create the PDF. Try again.");
    } finally {
      exportingLock.current = false;
      if (currentScope(scope)) setExporting(false);
    }
  }

  return (
    <div className="v4-scroll v4-letter">
      <header className="v4-head v4-letter-heading">
        <div><h1>Cover Letter</h1>
          <p>{draft ? "Review the details and make the letter your own." : "Turn your CV and a job description into a tailored first draft."}</p>
        </div>
        {draft && allowed && <Button onClick={() => void download()} disabled={busy}>{exporting ? "Building PDF…" : "Download PDF"}</Button>}
      </header>
      {!planReady ? <p role="status" className="v4-muted">Checking your plan…</p> : !allowed ? (
        <Card pad className="v4-stack">
          <h2>Cover letters are included in Pro and Career</h2>
          <p className="v4-muted">Upgrade to draft, edit and export a tailored letter.</p>
          <Link href={V4_PLAN_HREF} className="v4-link">See plans</Link>
        </Card>
      ) : (
        <>
          <Card pad className="v4-stack v4-letter-setup">
            <div className="v4-letter-heading">
              <div><h2>{!showBrief && draft ? [draft.letter.meta.role, draft.letter.meta.company].filter(Boolean).join(" · ") || "Letter brief" : "Letter brief"}</h2>
                <p className="v4-muted">{started && cv.basics.fullName.trim() ? `Current CV: ${cv.basics.fullName}` : "Add your CV in Studio to get started."}</p>
              </div>
              <div className="v4-letter-row">
                {showBrief && <Link href={V4_STUDIO_HREF} className="v4-link">Open CV Studio</Link>}
                {draft && <Button variant="ghost" disabled={busy} aria-expanded={editingBrief} onClick={() => setEditingBrief(!editingBrief)}>
                  {editingBrief ? "Hide brief" : "Edit brief"}
                </Button>}
                {!showBrief && !confirming && <Button disabled={!ready || busy} onClick={() => setConfirming(true)}>
                  {running ? "Writing…" : "Regenerate letter"}
                </Button>}
              </div>
            </div>
            {binding === undefined && <p role="status" className="v4-muted">Loading your saved CV…</p>}
            {showBrief && <div className="v4-form v4-letter-context">
              <div className="v4-letter-job">
                <label>Job description<textarea rows={draft ? 3 : 6} value={job} disabled={busy} onChange={e => { setJob(e.target.value); setConfirming(false); }} placeholder="Paste the full job posting here." /></label>
                <StudioWorkspaceJob disabled={busy} compact />
              </div>
              <div className="v4-fields v4-letter-tone">
                <label><span>Tone</span><select aria-label="Tone" value={tone} disabled={busy} onChange={e => setTone(e.target.value as CoverLetterTone)}>
                  {TONES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                </select></label>
                {!confirming && <Button disabled={!ready || busy} onClick={() => draft ? setConfirming(true) : void generate()}>
                  {running ? "Writing…" : draft ? "Regenerate letter" : "Generate cover letter"}
                </Button>}
              </div>
            </div>}
            {confirming && <div className="v4-letter-confirm" role="group" aria-label="Confirm regeneration">
              <p>Replace your edited letter with a new draft? Your current letter stays until generation succeeds.</p>
              <div className="v4-letter-row">
                <Button variant="ghost" onClick={() => setConfirming(false)}>Keep draft</Button>
                <Button disabled={!ready || busy} onClick={() => { setConfirming(false); void generate(); }}>Replace draft</Button>
              </div>
            </div>}
            {error && <p role="alert" className="v4-err">{error}</p>}
          </Card>

          {draft && <>
            <div className="v4-letter-heading">
              <div><h2>Your draft <span className="v4-eyebrow">{words} {words === 1 ? "word" : "words"}</span></h2>
                <p className="v4-muted">Drafts stay in this workspace until reload or sign-out.</p>
              </div>
              <div className="v4-letter-switch" role="group" aria-label="Letter view">
                <button type="button" aria-pressed={!preview} onClick={() => setPreview(false)}>Edit</button>
                <button type="button" aria-pressed={preview} onClick={() => setPreview(true)}>Preview</button>
              </div>
            </div>
            {sourceChanged && <p role="status" className="v4-muted">Your CV, template or job description has changed. This letter still uses its original source. Regenerate to use the current context.</p>}
            {exportMessage && <p role="status" className="v4-muted">{exportMessage}</p>}
            <div className="v4-letter-grid" data-preview={preview}>
              <Card pad><LetterEditor draft={draft} edit={edit} disabled={busy} /></Card>
              <Card pad className="v4-stack v4-letter-preview">
                <div><h2>Preview</h2><p className="v4-muted">{getTemplateInfo(draft.templateId)?.name ?? draft.templateId} · A4</p></div>
                <LetterPreview draft={draft} />
              </Card>
            </div>
          </>}
        </>
      )}
    </div>
  );
}
