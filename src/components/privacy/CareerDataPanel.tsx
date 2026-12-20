"use client";

import { useEffect, useState } from "react";
import { exportAccountData } from "@/app/actions/account";
import { publishConversationDeleted } from "@/lib/occ/conversationDeletion";
import "./career-data.css";

type RecordData = { id: string; [key: string]: unknown };
type Conversation = RecordData & { title: string; coachingSnapshots: RecordData[] };
type CareerData = {
  profile: Record<string, unknown> | null;
  advice: RecordData[];
  conversations: Conversation[];
  versions: RecordData[];
  applications: RecordData[];
  workspaceJob: RecordData | null;
};
type Target = { kind: "profile" | "advice" | "conversation" | "snapshot" | "application" | "workspace-job"; id?: string; label: string };

function RecordDetails({ label, value }: { label: string; value: unknown }) {
  return <details className="career-data-details"><summary>{label}</summary><pre>{JSON.stringify(value, null, 2)}</pre></details>;
}

export function CareerDataPanel() {
  const [data, setData] = useState<CareerData | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [target, setTarget] = useState<Target | null>(null);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/account/career-data", { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("Could not load your career data. Sign in again or retry.");
        return response.json() as Promise<CareerData>;
      })
      .then(value => { if (!controller.signal.aborted) setData(value); })
      .catch(() => { if (!controller.signal.aborted) setError("Could not load your career data. Sign in again or retry."); });
    return () => controller.abort();
  }, [revision]);

  async function remove() {
    if (!target || busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const params = new URLSearchParams({ kind: target.kind });
      if (target.id) params.set("id", target.id);
      const response = await fetch("/api/account/career-data?" + params, { method: "DELETE", cache: "no-store" });
      if (!response.ok) throw new Error("Delete failed.");
      if (target.kind === "conversation" && target.id) publishConversationDeleted(target.id);
      setTarget(null);
      setData(null);
      setRevision(n => n + 1);
      setNotice("Selected data deleted.");
    } catch {
      setError("Could not delete the selected data. Nothing is assumed deleted. Retry or reload.");
    } finally { setBusy(false); }
  }

  async function download() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const result = await exportAccountData();
      if (!result.ok) throw new Error(result.error);
      const url = URL.createObjectURL(new Blob([JSON.stringify(result.data, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "orire-account-data.json";
      document.body.appendChild(link);
      link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { setError("Could not export your data. Please retry."); }
    finally { setBusy(false); }
  }

  function deleteButton(value: Target) {
    return <button type="button" disabled={busy} onClick={() => { setTarget(value); setError(""); setNotice(""); }}>Delete {value.label}</button>;
  }

  return (
    <div className="career-data-panel">
      <section><h2>Export personal data</h2><p>Download a private JSON file containing saved account and career records. Keep the file secure.</p><button type="button" disabled={busy} onClick={() => void download()}>Export my data</button></section>
      {error && <p role="alert">{error} <button type="button" disabled={busy} onClick={() => { setError(""); setRevision(n => n + 1); }}>Retry loading</button></p>}
      {notice && <p role="status">{notice}</p>}
      {target && <section aria-label="Confirm deletion" className="career-data-confirm"><h2>Confirm permanent deletion</h2><p>Delete {target.label}? {target.kind === "conversation" ? "This also deletes its messages and coaching snapshots. " : ""}This cannot be undone.</p><button type="button" disabled={busy} onClick={() => void remove()}>Delete permanently</button> <button type="button" disabled={busy} onClick={() => setTarget(null)}>Cancel</button></section>}
      {!data ? (!error && <p role="status">Loading your career data…</p>) : <>
        <section><h2>Career profile</h2>{data.profile ? <><RecordDetails label="View saved profile" value={data.profile} />{deleteButton({ kind: "profile", label: "career profile" })}</> : <p>No saved profile.</p>}</section>
        <section><h2>Career advice ({data.advice.length})</h2>{data.advice.map(item => <div key={item.id}><RecordDetails label={String(item.summary ?? "Saved advice").slice(0, 100)} value={item} />{deleteButton({ kind: "advice", id: item.id, label: "advice" })}</div>)}</section>
        <section><h2>Conversations ({data.conversations.length})</h2>{data.conversations.map(item => {
          const { coachingSnapshots, ...transcript } = item;
          return <div key={item.id} className="career-data-record"><RecordDetails label={item.title} value={transcript} />{deleteButton({ kind: "conversation", id: item.id, label: "conversation " + item.title })}<h3>Coaching snapshots ({coachingSnapshots.length})</h3>{coachingSnapshots.map(snapshot => <div key={snapshot.id}><RecordDetails label={String(snapshot.kind ?? "Saved coaching")} value={snapshot} />{deleteButton({ kind: "snapshot", id: snapshot.id, label: "coaching snapshot" })}</div>)}</div>;
        })}</section>
        <section><h2>CV version history ({data.versions.length})</h2><p>Version records are read-only here. Manage the actual CVs in your CV library.</p>{data.versions.map(item => <RecordDetails key={item.id} label="Saved version" value={item} />)}</section>
        <section><h2>Workspace job</h2>{data.workspaceJob ? <><RecordDetails label="View saved workspace job" value={data.workspaceJob} />{deleteButton({ kind: "workspace-job", id: data.workspaceJob.id, label: "workspace job" })}<p>Removing this job does not delete copies saved in conversations or local Studio benchmarks.</p></> : <p>No saved workspace job.</p>}</section>
        <section><h2>Applications ({data.applications.length})</h2>{data.applications.map(item => <div key={item.id}><RecordDetails label={String(item.company ?? "Saved application")} value={item} />{deleteButton({ kind: "application", id: item.id, label: "application" })}</div>)}</section>
      </>}
    </div>
  );
}
