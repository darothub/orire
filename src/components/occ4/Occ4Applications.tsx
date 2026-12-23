"use client";

import { useEffect, useState } from "react";
import { APPLICATION_STATUSES, APPLICATION_STATUS_LABELS, type ApplicationStatus } from "@/lib/occ/applicationSave";
import { CopilotCard } from "@/components/ui/CopilotCard";
import { Button } from "@/components/ui/Button";
import { workspaceJobChanged } from "@/lib/v4/workspaceJobClient";
import { currentScope } from "@/lib/v4/cvResourceClient";
import { getStorageScopeState } from "@/lib/store/applyStorageScope";

type App = {
  id: string; company: string; role: string; status: ApplicationStatus;
  link: string | null; notes: string; documentId: string | null; updatedAt: string;
};

const Spark = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="var(--or-violet)" strokeWidth="2" aria-hidden>
    <path d="M12 2l2.4 7.4H22l-6 4.5 2.3 7.1L12 16.5 5.7 21l2.3-7.1-6-4.5h7.6z" />
  </svg>
);

/**
 * Applications board — Saved → Applied → Interview → Offer. Persisted to the
 * user's account via /api/occ/applications (no CV/JD text stored). Add, move
 * across stages, and remove, committing only after the server acknowledges the change.
 */
export function Occ4Applications({ seedRole = "", page = false }: { seedRole?: string; page?: boolean }) {
  const [apps, setApps] = useState<App[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState("");
  const [company, setCompany] = useState("");
  const [role, setRole] = useState(seedRole);
  const [adding, setAdding] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const r = await fetch("/api/occ/applications", { cache: "no-store" });
        const d = await r.json();
        if (cancelled) return;
        if (r.ok) setApps(Array.isArray(d.applications) ? d.applications : []);
        else setErr(typeof d.error === "string" ? d.error : "Couldn't load your applications.");
      } catch {
        if (!cancelled) setErr("Couldn't load your applications.");
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  async function add() {
    const c = company.trim();
    const scope = getStorageScopeState();
    if (!c || adding || !currentScope(scope)) return;
    setAdding(true); setErr("");
    try {
      const r = await fetch("/api/occ/applications", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ company: c, role: role.trim(), status: "saved" }),
      });
      const d = await r.json();
      if (!currentScope(scope)) return;
      if (r.ok && d.application) { setApps((a) => [d.application as App, ...a]); setCompany(""); setRole(""); workspaceJobChanged(); }
      else setErr(typeof d.error === "string" ? d.error : "Couldn't add that application.");
    } catch {
      setErr("Couldn't add that application.");
    } finally {
      setAdding(false);
    }
  }
  async function move(app: App, dir: 1 | -1) {
    const i = APPLICATION_STATUSES.indexOf(app.status) + dir;
    if (i < 0 || i >= APPLICATION_STATUSES.length) return;
    const status = APPLICATION_STATUSES[i];
    const scope = getStorageScopeState();
    if (pendingId || !currentScope(scope)) return;
    setPendingId(app.id); setErr("");
    try {
      const response = await fetch(`/api/occ/applications/${encodeURIComponent(app.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) });
      if (!currentScope(scope)) return;
      if (!response.ok) throw new Error("Move failed");
      setApps(a => a.map(x => x.id === app.id ? { ...x, status } : x));
      workspaceJobChanged();
    } catch { if (currentScope(scope)) setErr("Could not move the application. Please retry."); }
    finally { setPendingId(null); }
  }
  async function remove(app: App) {
    const scope = getStorageScopeState();
    if (pendingId || !currentScope(scope)) return;
    setPendingId(app.id); setErr("");
    try {
      const response = await fetch(`/api/occ/applications/${encodeURIComponent(app.id)}`, { method: "DELETE" });
      if (!currentScope(scope)) return;
      if (!response.ok) throw new Error("Delete failed");
      setApps(a => a.filter(x => x.id !== app.id));
      workspaceJobChanged();
    } catch { if (currentScope(scope)) setErr("Could not remove the application. Please retry."); }
    finally { setPendingId(null); }
  }

  const board = (
    <>
      <div className="occ4-apps-add">
        <input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Company" aria-label="Company" />
        <input value={role} onChange={(e) => setRole(e.target.value)} placeholder="Role (optional)" aria-label="Role" />
        <Button variant="gold" size="sm" disabled={!company.trim() || adding} onClick={() => void add()}>
          {adding ? "Adding…" : "Add"}
        </Button>
      </div>
      {!loaded ? (
        <p className="occ4-pv-empty">Loading your applications…</p>
      ) : (
        <div className="occ4-apps-board">
          {APPLICATION_STATUSES.map((s) => {
            const inCol = apps.filter((a) => a.status === s);
            return (
              <div className="occ4-apps-col" key={s}>
                <div className="occ4-apps-col-head">{APPLICATION_STATUS_LABELS[s]}<span>{inCol.length}</span></div>
                {inCol.map((a) => (
                  <div className="occ4-apps-card" key={a.id}>
                    <b>{a.company}</b>
                    {a.role && <span className="occ4-apps-role">{a.role}</span>}
                    <div className="occ4-apps-ctl">
                      <button type="button" onClick={() => void move(a, -1)} disabled={!!pendingId || s === "saved"} aria-label="Move back">‹</button>
                      <button type="button" onClick={() => void move(a, 1)} disabled={!!pendingId || s === "offer"} aria-label="Move forward">›</button>
                      <button type="button" onClick={() => void remove(a)} disabled={!!pendingId} aria-label="Remove">✕</button>
                    </div>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}
      {err && <p className="occ4-disclaimer" role="alert" style={{ color: "var(--or-gap)" }}>{err}</p>}
      {!page && <p className="occ4-disclaimer">Tracks where each application stands, saved to your account. No CV or JD text is stored here.</p>}
    </>
  );
  if (page) return <div className="v4-applications">{board}</div>;
  return <CopilotCard title="Applications" icon={<Spark />}>{board}</CopilotCard>;
}
