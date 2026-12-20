"use client";

import { useEffect, useRef, useState } from "react";
import { currentScope } from "@/lib/v4/cvResourceClient";
import { getStorageScopeState, subscribeStorageScope } from "@/lib/store/applyStorageScope";
import { fetchWorkspaceJob, subscribeWorkspaceJob, workspaceJobChanged, writeWorkspaceJob, type WorkspaceJobView } from "@/lib/v4/workspaceJobClient";
import { normalizeWorkspaceJob, sameWorkspaceJob, sameWorkspaceJobRef, type WorkspaceJob, type WorkspaceJobContent, type WorkspaceJobRef } from "@/modules/applications/contracts";
import { Button } from "@/components/ui/Button";
import "./workspaceJob.css";

type Props = {
  value: WorkspaceJobContent;
  binding: WorkspaceJobRef | null;
  disabled?: boolean;
  temporary?: boolean;
  compact?: boolean;
  onLoad: (job: WorkspaceJob) => void;
  onSaved: (job: WorkspaceJob) => void;
  onApplication: (id: string | null) => void;
};
type Approval = { action: "load" | "save"; value: WorkspaceJobContent; expected: WorkspaceJobRef | null; binding: WorkspaceJobRef | null; temporary: boolean };

/** Shared UI for the Studio job editor and Copilot attachment editor.
 * Loading and saving are deliberately explicit; chat history and local job
 * drafts are never overwritten by a background read. */
export function WorkspaceJobControls(props: Props) {
  const { value, binding, disabled, temporary, onApplication } = props;
  const [expanded, setExpanded] = useState(!props.compact);
  const mounted = useRef(false);
  const [view, setView] = useState<WorkspaceJobView | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [approval, setApproval] = useState<Approval | null>(null);
  const latest = useRef(props);
  const sequence = useRef(0);
  const locked = useRef(false);
  useEffect(() => { latest.current = props; }, [props]);
  useEffect(() => {
    let closed = false;
    const invalidate = () => { ++sequence.current; };
    mounted.current = true;
    async function refresh() {
      const scope = getStorageScopeState();
      if (!currentScope(scope)) return;
      const token = ++sequence.current;
      try {
        const data = await fetchWorkspaceJob(scope);
        if (!closed && token === sequence.current && currentScope(scope)) setView(data);
      } catch {
        if (!closed && token === sequence.current && currentScope(scope)) setNotice("Could not load your workspace job. Retry.");
      }
    }
    const stopScope = subscribeStorageScope(scope => {
      if (scope.ready && scope.userId) void refresh();
      else { ++sequence.current; setView(null); setApproval(null); }
    });
    const stopChange = subscribeWorkspaceJob(() => void refresh());
    return () => { closed = true; mounted.current = false; invalidate(); stopScope(); stopChange(); };
  }, []);
  const remote = view?.job ?? null;
  const linked = view?.applications.find(a => a.id === value.applicationId);
  const same = !!remote && sameWorkspaceJob(value, remote);
  const changed = !!binding && !sameWorkspaceJobRef(binding, remote);
  const valid = normalizeWorkspaceJob(value) !== null;
  const blocked = !!disabled || busy || !view;

  async function refresh() {
    if (locked.current) return;
    const scope = getStorageScopeState();
    if (!currentScope(scope)) return;
    const token = ++sequence.current;
    locked.current = true; setBusy(true); setNotice(""); setApproval(null);
    try {
      const data = await fetchWorkspaceJob(scope);
      if (token === sequence.current && currentScope(scope)) setView(data);
    } catch { if (currentScope(scope)) setNotice("Could not load your workspace job. Retry."); }
    finally { locked.current = false; setBusy(false); }
  }
  async function execute(action: "load" | "save", expected: WorkspaceJobRef | null, content: WorkspaceJobContent, source: WorkspaceJobRef | null, temp: boolean) {
    if (locked.current || latest.current.disabled || !mounted.current) return;
    const scope = getStorageScopeState();
    if (!currentScope(scope)) return;
    const unchanged = () => sameWorkspaceJob(latest.current.value, content) &&
      sameWorkspaceJobRef(latest.current.binding, source) && !!latest.current.temporary === temp && !latest.current.disabled;
    if (!unchanged()) { setApproval(null); setNotice("The draft changed. Choose the action again."); return; }
    locked.current = true; setBusy(true); setNotice(""); setApproval(null);
    try {
      if (action === "load") {
        const data = await fetchWorkspaceJob(scope);
        if (!currentScope(scope) || !mounted.current) return;
        ++sequence.current; setView(data);
        if (!data.job || !sameWorkspaceJobRef(data.job, expected)) {
          setNotice("The workspace job changed. Review it and try again."); return;
        }
        if (!unchanged()) { setNotice("Your newer draft is intact. Choose Load again."); return; }
        latest.current.onLoad(data.job); setNotice("Workspace job loaded.");
      } else {
        const normalized = normalizeWorkspaceJob(content);
        if (!normalized) return;
        const result = await writeWorkspaceJob(scope, expected, normalized);
        if (!currentScope(scope) || !mounted.current) { if (currentScope(scope) && result.ok) workspaceJobChanged(); return; }
        if (!result.ok) {
          setNotice(result.reason === "conflict" ? "The saved job changed. Your draft is intact. Reload the workspace job or refresh before replacing it." : "That application no longer exists. Choose another or unlink it.");
          workspaceJobChanged(); return;
        }
        if (unchanged()) {
          latest.current.onSaved(result.job); setNotice("Saved to your workspace.");
        } else setNotice("The earlier job was saved. Your newer local draft is intact.");
        setView(old => old && { ...old, job: result.job });
        workspaceJobChanged();
      }
    } catch { if (currentScope(scope)) setNotice("Could not complete the action. Your draft is intact."); }
    finally { locked.current = false; setBusy(false); }
  }
  function choose(action: "load" | "save") {
    if (blocked || !view) return;
    const expected = remote && { id: remote.id, updatedAt: remote.updatedAt };
    const confirm = action === "load" ? !!value.description.trim() && !same
      : !!temporary || (!!remote && !same && !sameWorkspaceJobRef(binding, remote));
    if (confirm) setApproval({ action, value: { ...value }, expected, binding, temporary: !!temporary });
    else void execute(action, expected, value, binding, !!temporary);
  }

  return <section className="workspace-job-controls" aria-label="Workspace job">
    <div className="workspace-job-head">
      <button type="button" className="workspace-job-toggle" aria-label="Workspace job options" aria-expanded={expanded} onClick={() => setExpanded(open => !open)}>
        <span><strong>Workspace job</strong><small>{same ? "Saved to your account" : changed ? "Saved job has changed" : remote ? "A saved job is available" : view ? "Not saved to your account" : "Loading saved job…"}</small></span><span aria-hidden>{expanded ? "⌃" : "⌄"}</span>
      </button>
      {expanded && <button type="button" className="workspace-job-refresh" disabled={busy || disabled} onClick={() => void refresh()} aria-label="Refresh workspace job">↻</button>}
    </div>
    {expanded && <>
    <div className="workspace-job-actions">
      <Button size="sm" variant="ghost" disabled={blocked || !remote} onClick={() => choose("load")}>Use saved workspace job</Button>
      <Button size="sm" disabled={blocked || !valid} onClick={() => choose("save")}>{remote && sameWorkspaceJobRef(binding, remote) ? "Update workspace job" : "Save to workspace"}</Button>
    </div>
    <label className="workspace-job-application">Linked application (optional)
      <select value={value.applicationId ?? ""} disabled={blocked} onChange={event => { setApproval(null); onApplication(event.target.value || null); }}>
        <option value="">No linked application</option>
        {value.applicationId && !linked && <option value={value.applicationId}>Application unavailable — unlink or choose another</option>}
        {view?.applications.map(a => <option key={a.id} value={a.id}>{a.company}{a.role ? " · " + a.role : ""}</option>)}
      </select>
    </label>
    {linked && <small className="workspace-job-context">{linked.company}{linked.role ? " · " + linked.role : ""} · {linked.status}{linked.documentId ? " · CV linked" : ""}</small>}
    {approval && <div className="workspace-job-confirm" role="group" aria-label="Confirm workspace job action">
      <p>{approval.action === "load" ? "Replace the job description and application selection in this editor with the saved workspace job?"
        : approval.temporary ? (approval.expected ? "Replace the saved workspace job? This saves the job to your account separately; it remains temporary in this chat unless you change chat retention." : "Save this job to your account separately? It will remain temporary in this chat unless you change the chat retention setting.")
        : "Replace the current saved workspace job with this draft and application selection?"}</p>
      <div className="workspace-job-actions">
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => setApproval(null)}>Cancel</Button>
        <Button size="sm" disabled={blocked} onClick={() => void execute(approval.action, approval.expected, approval.value, approval.binding, approval.temporary)}>{approval.action === "load" ? "Replace local job" : "Confirm workspace save"}</Button>
      </div>
    </div>}
    {notice && <p className="workspace-job-notice" role="status">{notice}</p>}
    </>}
  </section>;
}
