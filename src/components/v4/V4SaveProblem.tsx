"use client";

import { useState } from "react";
import { useCVStore } from "@/lib/store/cvStore";
import { useSyncStore } from "@/lib/store/syncStore";
import { keepStudioVersion, loadSavedVersion } from "@/lib/v4/workingCv";

/** Shown while Studio's latest changes are not in the cloud, so a failed save is never silent. */
export function V4SaveProblem() {
  const failed = useSyncStore(s => s.status === "error");
  const started = useCVStore(s => s.started);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  if (!started || (!failed && !busy)) return null;
  async function run(action: () => Promise<boolean>) {
    setBusy(true);
    setNotice("");
    try {
      if (!(await action())) setNotice("That didn’t work. Check your connection and try again. Your changes are still open here.");
    } finally { setBusy(false); }
  }
  return (
    <div className="v4-note v4-save-problem" role="alert">
      <span><b>Your latest changes aren’t saved.</b> The saved CV may have changed in another tab, or the connection dropped. {notice}</span>
      <span className="v4-note-actions">
        <button type="button" className="or-btn" disabled={busy} onClick={() => void run(loadSavedVersion)}>Discard mine, load saved</button>
        <button type="button" className="or-btn or-btn--primary" disabled={busy} onClick={() => void run(keepStudioVersion)}>{busy ? "Working…" : "Keep and save mine"}</button>
      </span>
    </div>
  );
}
