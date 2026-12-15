"use client";

import { useRef, type RefObject } from "react";
import { useCVStore } from "@/lib/store/cvStore";
import { V4Paper } from "./V4Paper";

/** Preview the real working document, never the synthetic simulation target. */
export function V4CurrentCvPreview({ dialogRef, notice, onClose }: {
  dialogRef: RefObject<HTMLDialogElement | null>;
  notice: string;
  onClose: () => void;
}) {
  const cv = useCVStore((s) => s.cv);
  const templateId = useCVStore((s) => s.activeTemplate);
  const trigger = useRef<HTMLButtonElement>(null);

  return (
    <>
      <button ref={trigger} type="button" className="or-btn" onClick={() => dialogRef.current?.showModal()}>Preview CV</button>
      <dialog ref={dialogRef} className="v4-dialog v4-current-cv" aria-label="Current CV preview" onClose={() => {
        onClose();
        if (dialogRef.current) dialogRef.current.scrollTop = 0;
        trigger.current?.focus();
      }}>
        <header className="v4-current-cv-head">
          <div>
            <h2 className="v4-h2">Your CV</h2>
            <p className="v4-muted" role="status">{notice || "Current working version"}</p>
          </div>
          <button type="button" className="or-btn" onClick={() => dialogRef.current?.close()} aria-label="Close CV preview">Close</button>
        </header>
        <section className="v4-current-cv-paper" aria-label="Updated CV">
          <V4Paper cv={cv} templateId={templateId} styled inert />
        </section>
      </dialog>
    </>
  );
}
