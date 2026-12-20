"use client";

import { authorizeExport, recordExport } from "@/app/actions/activity";
import { funnel } from "@/lib/analytics/funnel";
import type { CVData } from "@/lib/cv/schema";
import type { PageMode } from "@/lib/cv/page";
import { exportCVtoPDF } from "@/lib/export/pdf";
import { exportCVtoDocx } from "@/lib/export/docx";
import { cvToPlainText } from "@/lib/export/plaintext";
import { remainingNote } from "@/lib/plan/plan";
import { useUsageStore } from "@/lib/store/usageStore";
import { isRunActive, sharedRun } from "@/lib/store/runStore";

export type ExportFormat = "pdf" | "docx" | "txt";
export type ExportMessage = { kind: "ok" | "err"; text: string };
export type ExportRequest = { cv: CVData; template: string; name: string; company?: string; format: ExportFormat; mode: PageMode; embedData: boolean; paperId: "cv-paper" | "copilot-cv-paper"; actor?: string; current: () => boolean; file?: () => Promise<boolean> };

function downloadTextFile(fileName: string, text: string) {
  const safe = fileName.trim().replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ") || "cv";
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a"); a.href = url; a.download = `${safe}.txt`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
const failure = (text: string): ExportMessage => ({ kind: "err", text });

/** Never reuse another surface's export result or spend before checking the live source. */
export async function runCvExport(input: ExportRequest): Promise<ExportMessage> {
  if (!input.current()) return failure("Your CV or account changed. Start a new export.");
  if (input.format === "pdf" && !document.getElementById(input.paperId)) return failure("Couldn’t find the live CV to export. Try again.");
  if (isRunActive("cv-export")) return failure("Another CV download is in progress. Try again when it finishes.");
  return sharedRun("cv-export", "CV export", async () => {
    try {
      const authz = await authorizeExport(input.actor);
      if (!authz.ok) return failure(authz.block ? `${authz.block.title}, ${authz.block.body}` : "Downloads aren’t available right now.");
      if (!input.current()) return failure("Your CV or account changed before the download. Start a new export.");
      const ok = input.format === "pdf" ? await exportCVtoPDF(input.mode, input.name, input.cv, { paperId: input.paperId, embedData: input.embedData })
        : input.format === "docx" ? await exportCVtoDocx(input.name, input.cv) : downloadTextFile(input.name, cvToPlainText(input.cv));
      if (!ok) return failure("Couldn’t build the file. Try again.");
      funnel.firstExport(input.format);
      if (input.current()) {
        void recordExport({ format: input.format, template: input.template, company: input.company?.trim() || null }, input.actor).catch(() => undefined);
        void useUsageStore.getState().refresh();
      }
      let filed = false;
      if (input.file && input.current()) { try { filed = await input.file(); } catch { /* download already succeeded */ } }
      const left = remainingNote("download", authz.cap, authz.used);
      return { kind: "ok", text: `Downloaded “${input.name}.${input.format}”.${input.file ? filed ? " Filed in your version library." : " The library copy could not be saved." : ""}${left ? ` ${left}` : ""}` };
    } catch (e) { return failure(e instanceof Error ? e.message : "Couldn’t complete the download."); }
  });
}
