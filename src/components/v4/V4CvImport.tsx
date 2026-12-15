"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createVersion } from "@/app/actions/library";
import { cvDataFromParsed } from "@/lib/cv/fromParsed";
import { parseCVText, type ParsedCV } from "@/lib/ingest/parse";
import { useCVStore } from "@/lib/store/cvStore";
import { useLibraryStore } from "@/lib/store/libraryStore";
import { V4_STUDIO_HREF } from "@/lib/v4/nav";
import { Button } from "@/components/ui/Button";

/** Deterministic import, independent of the Copilot and all AI allowances. */
export function V4CvImport() {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [savedId, setSavedId] = useState<string | null>(null);
  const [savedName, setSavedName] = useState("");

  function show() {
    setFile(null);
    setError("");
    setSavedId(null);
    setSavedName("");
    if (input.current) input.current.value = "";
    dialog.current?.showModal();
  }

  async function importFile() {
    if (!file || busy || savedId) return;
    setError("");
    const ext = file.name.split(".").pop()?.toLowerCase();
    if (!ext || !["pdf", "docx", "txt"].includes(ext)) {
      setError("Choose a PDF, DOCX or TXT file.");
      return;
    }
    // Leave room for multipart overhead within the hosted function body limit.
    const max = (ext === "txt" ? 1 : 4) * 1024 * 1024;
    if (!file.size || file.size > max) {
      setError(ext === "txt" ? "Choose a nonempty TXT file up to 1 MB." : "Choose a nonempty PDF or DOCX file up to 4 MB.");
      return;
    }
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
      <dialog ref={dialog} className="v4-dialog v4-import" aria-label="Upload new CV" onCancel={(event) => { if (busy) event.preventDefault(); }}>
        <div className="v4-dialog-head">
          <b>Upload new CV</b>
          <Button variant="ghost" disabled={busy} onClick={() => dialog.current?.close()}>Close</Button>
        </div>
        {savedId ? (
          <>
            <p role="status">{savedName} saved as a new private version.</p>
            <p>Opening it switches the working CV. Make sure your previous edits are saved before switching.</p>
            <Button disabled={busy} onClick={() => void openInStudio()}>{busy ? "Opening…" : "Open in Studio"}</Button>
          </>
        ) : (
          <form onSubmit={(event) => { event.preventDefault(); void importFile(); }}>
            <p>PDF or DOCX up to 4 MB, or TXT up to 1 MB. Your existing CVs are kept. No AI is required.</p>
            <label>
              <span>Choose CV file</span>
              <input ref={input} type="file" accept=".pdf,.docx,.txt" disabled={busy} onChange={(event) => { setFile(event.currentTarget.files?.[0] ?? null); setError(""); }} />
            </label>
            <Button type="submit" disabled={!file || busy}>{busy ? "Importing…" : "Import CV"}</Button>
          </form>
        )}
        {error && <p role="alert">{error}</p>}
      </dialog>
    </>
  );
}
