"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { ReadOnlyCvPreview } from "@/components/templates/PreviewEditing";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useCVStore } from "@/lib/store/cvStore";
import { useLibraryStore } from "@/lib/store/libraryStore";
import { useSyncStore } from "@/lib/store/syncStore";
import { TEMPLATE_CATALOG } from "@/lib/templates/catalog";
import {
  BUILDER_STEPS, builderIssues, builderStep, dropEmptyEntries, stepStatuses,
  type BuilderIssue, type BuilderStep, type StepStatus,
} from "@/lib/v4/cvBuilder";
import { V4_EXPORT_HREF, V4_LIBRARY_HREF, V4_STUDIO_HREF } from "@/lib/v4/nav";
import { useHydrated } from "@/lib/v4/useHydrated";
import { saveWorkingNow, startNewCv, type StartCvResult } from "@/lib/v4/workingCv";
import { BuilderSection } from "./V4CvBuilderSections";
import { V4Paper } from "./V4Paper";
import "./cvBuilder.css";

const STATUS_TEXT: Record<StepStatus, string> = { empty: "not started", fix: "needs attention", done: "done" };
const START_ERROR: Record<Exclude<StartCvResult, "started">, string> = {
  "current-unsaved": "Your current CV has changes that couldn’t be saved, so nothing was replaced. Reload the page and try again.",
  "not-created": "Couldn’t create your CV. Check your connection and try again.",
  "not-opened": "Your new CV was created but couldn’t be opened. Open it from the Version library.",
};

/** The step lives in the URL, so Back, reload and bookmarks return to the same section. */
function showStep(step: BuilderStep | null) {
  const url = new URL(window.location.href);
  if (step) url.searchParams.set("section", step);
  else url.searchParams.delete("section");
  window.history.pushState(null, "", url);
}

/** Drop rows that were added but never filled in. */
function tidyWorkingCv() {
  const { cv } = useCVStore.getState();
  const tidy = dropEmptyEntries(cv);
  if (tidy !== cv) useCVStore.setState({ cv: tidy });
}

/** Create CV: build a CV section by section, see it take shape, and save it to the library. */
export function V4CvBuilder() {
  const hydrated = useHydrated();
  const step = builderStep(useSearchParams().get("section"));
  const started = useCVStore((s) => s.started);
  const loading = useCVStore((s) => s.cloudBinding === undefined);
  const failed = useSyncStore((s) => s.status === "error");
  // A reload leaves focus alone; coming from the start panel moves it into the first section.
  const [entered, setEntered] = useState(false);

  if (!hydrated) return null;
  if (loading) {
    return failed
      ? <p className="v4-msg err" role="alert">Couldn’t load your saved CV. Reload the page to try again.</p>
      : <p className="v4-muted" role="status">Loading your CV…</p>;
  }
  return started && step ? <Builder step={step.key} focusFirst={entered} />
    : <StartPanel started={started} onOpen={() => { setEntered(true); showStep("contact"); }} />;
}

function StartPanel({ started, onOpen }: { started: boolean; onOpen: () => void }) {
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const person = useCVStore((s) => s.cv.basics.fullName.trim());

  async function start() {
    if (busy) return;
    setBusy(true);
    setError("");
    const result = await startNewCv(title.trim() || "My CV");
    setBusy(false);
    if (result === "started") onOpen();
    else setError(START_ERROR[result]);
  }

  return (
    <div className="v4-cvb-start">
      <Card pad>
        <form className="v4-form v4-cvb-startform" onSubmit={(e) => { e.preventDefault(); void start(); }}>
          <div>
            <h2 className="v4-page-title">Create a CV from scratch</h2>
            <p className="v4-muted">Fill in one section at a time and watch the page take shape. You can leave and come back whenever you like.</p>
          </div>
          <label>
            CV name
            <input value={title} maxLength={120} disabled={busy} onChange={(e) => setTitle(e.target.value)} placeholder="My CV" />
            <span className="v4-hint">Only you see this. It’s how you’ll find the CV in your Version library.</span>
          </label>
          {error && <p className="v4-msg err" role="alert">{error}</p>}
          <Button type="submit" disabled={busy}>{busy ? "Creating…" : "Start my CV"}</Button>
          <p className="v4-hint">Building and saving is free on every plan and uses none of your AI allowance.</p>
        </form>
      </Card>
      {started && (
        <Card pad className="v4-cvb-continue">
          <h2 className="v4-h2">Or carry on with your current CV</h2>
          <p className="v4-muted">{person ? `${person}’s CV` : "Your current CV"} is open in the Studio. Starting a new one keeps it in your Version library.</p>
          <Button variant="ghost" disabled={busy} onClick={onOpen}>Edit it section by section</Button>
        </Card>
      )}
    </div>
  );
}

type SaveState = "idle" | "saving" | "saved" | "failed";
/** Where a Fix button points: the entry to open and the field to focus. */
export type FixTarget = Pick<BuilderIssue, "entryId" | "focus">;

function Builder({ step, focusFirst }: { step: BuilderStep; focusFirst: boolean }) {
  const cv = useCVStore((s) => s.cv);
  const templateId = useCVStore((s) => s.activeTemplate);
  const setTemplate = useCVStore((s) => s.setTemplate);
  const documentId = useCVStore((s) => s.cloudBinding?.id);
  const title = useLibraryStore((s) => s.versions.find((v) => v.id === documentId)?.name);
  const [pane, setPane] = useState<"edit" | "preview">("edit");
  const [target, setTarget] = useState<FixTarget | null>(null);
  const [save, setSave] = useState<SaveState>("idle");
  const [savedCv, setSavedCv] = useState(cv);
  const heading = useRef<HTMLHeadingElement>(null);
  const rail = useRef<HTMLOListElement>(null);
  const shownStep = useRef(focusFirst ? null : step);

  const shown = useDeferredValue(cv);
  const paper = useMemo(() => dropEmptyEntries(shown), [shown]);
  const statuses = useMemo(() => stepStatuses(shown), [shown]);
  const issues = useMemo(() => builderIssues(shown), [shown]);

  const index = BUILDER_STEPS.findIndex((s) => s.key === step);
  const info = BUILDER_STEPS[index];
  const previous = BUILDER_STEPS[index - 1];
  const next = BUILDER_STEPS[index + 1];

  // Move focus to the new section (or the exact field a Fix button names), however the step changed.
  useEffect(() => {
    if (shownStep.current === step && !target) return;
    shownStep.current = step;
    const field = target?.focus ? document.getElementById(target.focus) : null;
    (field ?? heading.current)?.focus({ preventScroll: true });
    (field ?? heading.current)?.scrollIntoView({ block: "center" });
    const current = rail.current?.querySelector<HTMLElement>("[aria-current]");
    if (rail.current && current) rail.current.scrollLeft = current.offsetLeft - rail.current.offsetLeft - 16;
  }, [step, target]);

  function go(to: BuilderStep, fix: FixTarget | null = null) {
    tidyWorkingCv();
    setTarget(fix);
    setPane("edit");
    if (to !== step) showStep(to);
  }

  async function saveCv() {
    if (save === "saving") return;
    tidyWorkingCv();
    const snapshot = useCVStore.getState().cv;
    setSave("saving");
    const ok = await saveWorkingNow();
    setSavedCv(snapshot);
    setSave(ok ? "saved" : "failed");
    if (ok) void useLibraryStore.getState().refreshFromCloud();
  }

  return (
    <div className={`v4-cvb show-${pane}`}>
      <div className="v4-cvb-layout">
        <div className="v4-cvb-head">
          <div className="v4-cvb-title">
            <h2 className="v4-page-title">{title ?? "Your CV"}</h2>
            <AutosaveStatus />
          </div>
          <div className="v4-cvb-headactions">
            <Button variant="ghost" onClick={() => { tidyWorkingCv(); showStep(null); }}>New CV</Button>
            <Button onClick={() => void saveCv()} disabled={save === "saving"}>{save === "saving" ? "Saving…" : "Save CV"}</Button>
          </div>
        </div>

        {save === "saved" && savedCv === cv && (
          <p className="v4-msg ok v4-cvb-saved" role="status">
            <span>Saved to your <Link href={V4_LIBRARY_HREF}>Version library</Link>.</span>
            <span><Link href={V4_STUDIO_HREF}>Open in Studio</Link></span>
          </p>
        )}
        {save === "failed" && (
          <p className="v4-msg err" role="alert">Your CV wasn’t saved. It’s still here on this device. Check your connection and try again. If it keeps failing, it may have been changed in another tab.</p>
        )}

        <nav aria-label="CV sections">
          <ol className="v4-cvb-steps" ref={rail}>
            {BUILDER_STEPS.map((s) => (
              <li key={s.key}>
                <button type="button" className={`v4-cvb-step ${statuses[s.key]}${s.key === step ? " on" : ""}`} aria-current={s.key === step ? "step" : undefined}
                  aria-label={s.key === "review" ? undefined : `${s.label}, ${STATUS_TEXT[statuses[s.key]]}`} onClick={() => go(s.key)}>
                  {s.key !== "review" && <i aria-hidden>{statuses[s.key] === "done" ? "✓" : statuses[s.key] === "fix" ? "!" : ""}</i>}
                  {s.label}
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <div className="v4-seg v4-cvb-panes" role="group" aria-label="View">
          {(["edit", "preview"] as const).map((p) => (
            <button key={p} type="button" aria-pressed={pane === p} className={pane === p ? "on" : ""} onClick={() => setPane(p)}>{p === "edit" ? "Edit" : "Preview"}</button>
          ))}
        </div>

        <div className="v4-cvb-grid">
          <section className="v4-cvb-form" aria-labelledby="v4-cvb-heading">
            <header>
              <h3 id="v4-cvb-heading" ref={heading} tabIndex={-1}>{info.title}</h3>
              <p className="v4-muted">{info.hint}</p>
            </header>
            {step === "review"
              ? <Review issues={issues} onFix={(issue) => go(issue.step, issue)} />
              : <BuilderSection key={step} step={step} target={target} />}
            <footer className="v4-cvb-nav">
              {previous ? <Button variant="ghost" aria-label={`Back: ${previous.label}`} onClick={() => go(previous.key)}>Back</Button> : <span />}
              {next
                ? <Button aria-label={`Next: ${next.label}`} onClick={() => go(next.key)}><span>Next<span className="v4-cvb-navto">: {next.label}</span></span></Button>
                : <Button onClick={() => void saveCv()} disabled={save === "saving"}>{save === "saving" ? "Saving…" : "Save CV"}</Button>}
            </footer>
          </section>

          <aside className="v4-cvb-preview" aria-label="CV preview">
            <label className="v4-cvb-template">
              Template
              <select value={templateId} onChange={(e) => setTemplate(e.target.value)}>
                {TEMPLATE_CATALOG.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
            <div className="v4-cvb-paper">
              <ReadOnlyCvPreview><V4Paper cv={paper} templateId={templateId} styled inert /></ReadOnlyCvPreview>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}

function AutosaveStatus() {
  const status = useSyncStore((s) => s.status);
  const saved = useSyncStore((s) => s.saved);
  const cv = useCVStore((s) => s.cv);
  const text = status === "error" ? "Not saved to your account yet"
    : status === "saving" ? "Saving…"
    : saved?.cv === cv ? "All changes saved"
    : "Saves as you type";
  return <p className={`v4-hint${status === "error" ? " err" : ""}`}>{text}</p>;
}

function Review({ issues, onFix }: { issues: BuilderIssue[]; onFix: (issue: BuilderIssue) => void }) {
  const groups = [
    { level: "fix", title: "Fix before you send it", items: issues.filter((i) => i.level === "fix") },
    { level: "tip", title: "Worth adding", items: issues.filter((i) => i.level === "tip") },
  ].filter((g) => g.items.length > 0);
  return (
    <div className="v4-cvb-review">
      {groups.length === 0 && <p className="v4-msg ok">Every section is filled in. Read the preview once more, then save.</p>}
      {groups.map((g) => (
        <section key={g.level} aria-label={g.title}>
          <h4>{g.title}</h4>
          <ul>
            {g.items.map((issue) => (
              <li key={`${issue.step}-${issue.message}`} className={g.level}>
                <span>{issue.message}</span>
                <button type="button" className="or-btn" aria-label={`${g.level === "fix" ? "Fix" : "Add"}: ${issue.message}`} onClick={() => onFix(issue)}>{g.level === "fix" ? "Fix" : "Add"}</button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <p className="v4-muted">You can save at any point and finish later. When it’s ready, <Link href={V4_EXPORT_HREF} className="v4-cvb-inline">export it</Link> as PDF or Word.</p>
    </div>
  );
}
