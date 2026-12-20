"use client";

import { useMemo, useState } from "react";
import { useCVStore } from "@/lib/store/cvStore";
import { useLibraryStore } from "@/lib/store/libraryStore";
import { useWriteGate } from "@/lib/store/accountStore";
import { cvToPlainText } from "@/lib/export/plaintext";
import { runCvExport, type ExportFormat, type ExportMessage } from "@/lib/v4/exportRun";
import { getStorageScopeState } from "@/lib/store/applyStorageScope";
import type { PageMode } from "@/lib/cv/page";
export type { ExportFormat, ExportMessage } from "@/lib/v4/exportRun";

/**
 * Everything an export screen needs besides its layout: file name and company,
 * PDF options, the download gate, and the copy / download actions. Shared by
 * the workspace Export view and the v4 Export page so the gating, credit
 * accounting and library filing stay in one place. PDF export rasterises the
 * element with id "cv-paper", so the screen must render one.
 */
export function useCvExport() {
  const cv = useCVStore((s) => s.cv);
  const baseline = useCVStore((s) => s.baseline);
  const active = useCVStore((s) => s.activeTemplate);
  const fileExport = useLibraryStore((s) => s.recordExport);
  const lastCompany = useLibraryStore((s) => s.lastCompany);

  const person = cv.basics.fullName.trim();
  const defaultName = useMemo(() => (person ? `${person} · CV` : "Orire: CV"), [person]);

  const [fileName, setFileName] = useState(defaultName);
  const [company, setCompany] = useState(lastCompany);
  const [mode, setMode] = useState<PageMode>("paged");
  // Defaults on: lets this exact PDF be re-imported later with zero drift
  // (see orireEmbed.ts). Off before sending somewhere the recipient shouldn't
  // silently receive your full structured CV embedded in the file metadata.
  const [embedData, setEmbedData] = useState(true);
  const [busyFormat, setBusyFormat] = useState<ExportFormat | null>(null);
  const [msg, setMsg] = useState<ExportMessage | null>(null);
  const gate = useWriteGate("download your CV");

  // Copy the CV as plain text for pasting into an application form. Free and
  // ungated: the content is already on screen, so this is a convenience, not a
  // new export — it never spends a download credit.
  const copyPlainText = async () => {
    try {
      await navigator.clipboard.writeText(cvToPlainText(cv));
      setMsg({ kind: "ok", text: "Plain text copied, paste it into any application form." });
    } catch {
      setMsg({ kind: "err", text: "Couldn’t copy. Your browser may be blocking clipboard access." });
    }
  };

  const doExport = async (format: ExportFormat) => {
    if (!gate.guard()) {
      setMsg({ kind: "err", text: gate.reason ?? "Verify your email to download." });
      return;
    }
    if (busyFormat) return;
    const scope = getStorageScopeState();
    const activeId = useLibraryStore.getState().activeId;
    const binding = useCVStore.getState().cloudBinding;
    const current = () => {
      const now = getStorageScopeState();
      return scope.ready && now.ready && now.generation === scope.generation && now.userId === scope.userId && useCVStore.getState().cv === cv && useCVStore.getState().activeTemplate === active && useCVStore.getState().cloudBinding === binding && useLibraryStore.getState().activeId === activeId;
    };
    const name = fileName.trim() || defaultName;
    setBusyFormat(format); setMsg(null);
    try {
      setMsg(await runCvExport({ cv, template: active, name, company, format, mode, embedData, paperId: "cv-paper", actor: scope.userId ?? undefined, current,
        file: () => fileExport({ name, company: company.trim(), person, template: active, cv, baseline }),
      }));
    } finally { setBusyFormat(null); }
  };

  return {
    defaultName, fileName, setFileName, company, setCompany, mode, setMode, embedData, setEmbedData,
    busyFormat, busy: busyFormat !== null, msg, gate, copyPlainText, doExport,
  };
}
