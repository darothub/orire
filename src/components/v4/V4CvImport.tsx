"use client";

import { useRef, useState, type DragEvent } from "react";
import { useRouter } from "next/navigation";
import { createVersion } from "@/app/actions/library";
import { cvDataFromParsed } from "@/lib/cv/fromParsed";
import { parseCVText, type ParsedCV } from "@/lib/ingest/parse";
import { useCVStore } from "@/lib/store/cvStore";
import { useLibraryStore } from "@/lib/store/libraryStore";
import { V4_STUDIO_HREF } from "@/lib/v4/nav";
import { Button } from "@/components/ui/Button";

type ImportIconName = "upload" | "file" | "close" | "lock" | "check" | "arrow";

function ImportIcon({ name }: { name: ImportIconName }) {
  const paths: Record<ImportIconName, string> = {
    upload: "M12 16V4m-5 5 5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3",
    file: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8m-8 4h6",
    close: "m6 6 12 12M18 6 6 18",
    lock: "M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3",
    check: "m5 12 4 4L19 6",
    arrow: "M4 12h16m-6-6 6 6-6 6",
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}

function validateFile(file: File): string {
  const ext = file.name.split(".").pop()?.toLowerCase();
  if (!ext || !["pdf", "docx", "txt"].includes(ext)) return "Choose a PDF, DOCX or TXT file.";
  // Leave room for multipart overhead within the hosted function body limit.
  const max = (ext === "txt" ? 1 : 4) * 1024 * 1024;
  if (!file.size || file.size > max) return ext === "txt" ? "Choose a nonempty TXT file up to 1 MB." : "Choose a nonempty PDF or DOCX file up to 4 MB.";
  return "";
}

function fileDetails(file: File): string {
  const ext = file.name.split(".").pop()?.toUpperCase();
  const size = file.size >= 1024 * 1024
    ? `${(file.size / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(file.size / 1024))} KB`;
  return `${ext} document · ${size}`;
}

/** Deterministic import, independent of the Copilot and all AI allowances. */
export function V4CvImport() {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [savedId, setSavedId] = useState<string | null>(null);
  const [savedName, setSavedName] = useState("");

  function show() {
    setFile(null);
    dragDepth.current = 0;
    setDragging(false);
    setError("");
    setSavedId(null);
    setSavedName("");
    if (input.current) input.current.value = "";
    dialog.current?.showModal();
  }

  function selectFiles(files: FileList | File[]) {
    if (busy || savedId) return;
    if (input.current) input.current.value = "";
    if (!files.length) return;
    const next = files.length === 1 ? files[0] : null;
    const message = next ? validateFile(next) : "Choose one CV file at a time.";
    setFile(message ? null : next);
    setError(message);
  }

  function removeFile() {
    setFile(null);
    setError("");
    if (input.current) input.current.value = "";
  }

  function onDragEnter(event: DragEvent) {
    event.preventDefault();
    if (busy || savedId || !event.dataTransfer.types.includes("Files")) return;
    dragDepth.current += 1;
    setDragging(true);
  }

  function onDragLeave(event: DragEvent) {
    event.preventDefault();
    if (dragDepth.current > 0) dragDepth.current -= 1;
    if (dragDepth.current === 0) setDragging(false);
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    if (!busy && !savedId) selectFiles(event.dataTransfer.files);
  }

  async function importFile() {
    if (!file || busy || savedId) return;
    setError("");
    const message = validateFile(file);
    if (message) {
      setError(message);
      return;
    }
    const ext = file.name.split(".").pop()?.toLowerCase();
    setBusy(true);
    try {
      let parsed: ParsedCV;
      if (ext === "txt") {
        const raw = (await file.text()).trim();
        if (!raw) throw new Error("No readable text was found.");
        parsed = parseCVText(raw);
      } else {
        const form = new FormData();
        form.append("files", file);
        const response = await fetch("/api/parse", { method: "POST", body: form, cache: "no-store" });
        if (response.status === 413) throw new Error("The document is too large to upload. Try a smaller file.");
        const payload = await response.json().catch(() => null);
        if (!response.ok) throw new Error(payload?.error || "Could not read the file.");
        const result = payload?.files?.[0];
        if (!result?.parsed || result.error) throw new Error(result?.error || "No readable CV was found.");
        parsed = result.parsed as ParsedCV;
      }
      const cv = cvDataFromParsed(parsed);
      if (!cv.basics.fullName.trim() && !cv.basics.summary.trim() && !cv.experience.length && !cv.education.length && !cv.skills.length && !cv.projects.length && !cv.certifications.length) {
        throw new Error("No CV details could be extracted. Try a text-based PDF, DOCX or TXT file.");
      }
      const name = file.name.replace(/\.[^.]+$/, "").trim().slice(0, 120) || "Imported CV";
      // Persist a separate private, inactive version first. Never send imported
      // data through the current working document's autosave binding.
      const result = await createVersion({ title: name, template: useCVStore.getState().activeTemplate, data: cv, baseline: null, makeActive: false });
      if (!result.ok) throw new Error("Could not save your CV. Check your account and try again.");
      setSavedId(result.id);
      setSavedName(name);
      await useLibraryStore.getState().refreshFromCloud();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not import your CV.");
    } finally {
      setBusy(false);
    }
  }

  async function openInStudio() {
    if (!savedId || busy) return;
    setError("");
    setBusy(true);
    try {
      await useLibraryStore.getState().refreshFromCloud();
      await useLibraryStore.getState().activate(savedId);
      if (useCVStore.getState().cloudBinding?.id !== savedId) throw new Error("Your CV is saved in the Library, but could not be opened. Try opening it from the Library.");
      dialog.current?.close();
      router.push(V4_STUDIO_HREF);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Your CV is saved, but could not be opened.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button onClick={show}>Upload new CV</Button>
      <dialog ref={dialog} className="v4-dialog v4-import" aria-label="Upload new CV"
        onCancel={(event) => { if (busy) event.preventDefault(); }}
        onDragEnter={onDragEnter} onDragLeave={onDragLeave} onDrop={onDrop}
        onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = busy || savedId ? "none" : "copy"; }}>
        <div className="v4-import-head">
          <span className={`v4-import-icon${savedId ? " is-saved" : ""}`}><ImportIcon name={savedId ? "check" : "upload"} /></span>
          <button type="button" className="v4-import-icon-button" aria-label="Close upload dialog" disabled={busy} onClick={() => dialog.current?.close()}><ImportIcon name="close" /></button>
        </div>
        <div className="v4-import-title">
          <h2>{savedId ? "CV imported successfully" : "Upload new CV"}</h2>
          <p>{savedId ? "Your CV is now available in your Library." : "Import your CV to start editing in Orire."}</p>
        </div>
        {savedId ? (
          <div className="v4-import-content">
            <div className="v4-import-file" role="status">
              <span className="v4-import-icon"><ImportIcon name="file" /></span>
              <span className="v4-import-file-info"><strong>{savedName}</strong><small>saved as a new private version.</small></span>
              <span className="v4-import-check"><ImportIcon name="check" /></span>
            </div>
            <p className="v4-import-note">Opening it switches the working CV. Make sure your previous edits are saved before switching.</p>
            {error && <p className="v4-import-error" role="alert">{error}</p>}
            <Button block className="v4-import-primary" disabled={busy} onClick={() => void openInStudio()}>{busy ? <><span className="v4-import-spinner" aria-hidden="true" />Opening…</> : <>Open in Studio <ImportIcon name="arrow" /></>}</Button>
          </div>
        ) : (
          <form className="v4-import-content" onSubmit={(event) => { event.preventDefault(); void importFile(); }}>
            <input ref={input} type="file" accept=".pdf,.docx,.txt" aria-label="Choose CV file" hidden disabled={busy} onChange={(event) => { selectFiles(Array.from(event.currentTarget.files ?? [])); }} />
            {file ? (
              <div className={`v4-import-selection${dragging ? " is-dragging" : ""}`}>
                <div className="v4-import-file">
                  <span className="v4-import-icon"><ImportIcon name="file" /></span>
                  <span className="v4-import-file-info"><strong title={file.name}>{file.name}</strong><small>{fileDetails(file)}</small></span>
                  <button type="button" className="v4-import-icon-button" aria-label="Remove selected file" disabled={busy} onClick={removeFile}><ImportIcon name="close" /></button>
                </div>
                <button type="button" className="v4-import-replace" disabled={busy} onClick={() => input.current?.click()}>Choose a different file</button>
              </div>
            ) : (
              <button type="button" className={`v4-import-drop${dragging ? " is-dragging" : ""}`} disabled={busy}
                onClick={() => input.current?.click()} aria-label="Browse files">
                <span className="v4-import-drop-icon"><ImportIcon name="file" /></span>
                <strong>{dragging ? "Drop your CV to select it" : "Drag and drop your CV here"}</strong>
                <span>or <b>Browse files</b></span>
                <small>PDF, DOCX up to 4 MB · TXT up to 1 MB</small>
              </button>
            )}
            {error && <p className="v4-import-error" role="alert">{error}</p>}
            <p className="v4-import-note"><ImportIcon name="lock" /> Your CV is private. Existing CVs stay unchanged.</p>
            <Button block className="v4-import-primary" type="submit" disabled={!file || busy}>{busy ? <><span className="v4-import-spinner" aria-hidden="true" />Importing…</> : <>Import CV <ImportIcon name="arrow" /></>}</Button>
          </form>
        )}
      </dialog>
    </>
  );
}
