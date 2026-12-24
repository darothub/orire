"use client";

import { useRef, useState } from "react";
import { useUsageStore } from "@/lib/store/usageStore";
import { useCollapsed } from "@/lib/v4/useCollapsed";
import { chatMeta } from "@/lib/v4/copilot";
import { fullTime, listTime } from "@/lib/v4/chatTime";

export interface PanelChat { id: string; title: string; saved: boolean; /** Last activity, in epoch ms. */ at?: number }

interface Props {
  chats: PanelChat[];
  activeId: string;
  listStatus: "loading" | "failed" | "ready";
  hasOlder: boolean;
  onLoadPage: () => void;
  /** A run is in flight: switching, starting or deleting chats is locked. */
  busy: boolean;
  onNew: () => void;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  /** Career chats surface save failures beside the composer. */
  autoSave: boolean | undefined;
  onSave: () => void;
  saveLabel: string;
  canSave: boolean;
  /** Mobile: close the drawer after a choice. */
  onChoose: () => void;
  drawerOpen: boolean;
  compact: boolean;
}

const I = {
  trash: "M3 6h18M9 6V3h6v3M5 6l1 14q0 1 1 1h10q1 0 1-1l1-14M10 10v7m4-7v7",
  plus: "M12 5v14M5 12h14",
  history: "M3 12a9 9 0 109-9 9 9 0 00-6.4 2.6L3 8M3 3v5h5M12 7v5l3 2",
  search: "M20 20l-5-5M17 10a7 7 0 11-14 0 7 7 0 0114 0",
  left: "M15 6l-6 6 6 6",
  right: "M9 6l6 6-6 6",
};
const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d={d} /></svg>;

/** The Copilot's left panel: new chat, search, chats and the Copilot-reply meter. */
export function V4CopilotPanel({ chats, activeId, listStatus, hasOlder, onLoadPage, busy, onNew, onOpen, onDelete, autoSave, onSave, saveLabel, canSave, onChoose, drawerOpen, compact }: Props) {
  const [preferredCollapsed, toggleCollapsed] = useCollapsed("copilot-panel");
  const collapsed = preferredCollapsed && !compact;
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const panelRef = useRef<HTMLDivElement>(null);
  const cancelFocus = useRef<string | null>(null);
  const confirmFocus = useRef(false);
  const chat = useUsageStore((s) => s.summary?.metrics.chat);
  const left = chat && chat.cap !== null ? Math.max(0, chat.cap - chat.used) : null;
  const cap = chat?.cap ?? null;
  const term = query.trim().toLowerCase();
  const results = chats.filter(c => c.title.toLowerCase().includes(term));

  return (
    <div ref={panelRef} tabIndex={-1}
      className={`v4-cop-panel${collapsed ? " v4-cop-panel--collapsed" : ""}`}
      role={drawerOpen ? "dialog" : "navigation"} aria-modal={drawerOpen || undefined}
      aria-label={drawerOpen ? "Conversations" : "Copilot"}>
      {drawerOpen && <button type="button" className="v4-cop-drawer-close" aria-label="Close conversations" onClick={onChoose}>×</button>}
      <button type="button" className="v4-cop-new" disabled={busy} onClick={() => { setQuery(""); setConfirmDel(null); onNew(); onChoose(); }} aria-label="New chat" title="New chat">
        <Icon d={I.plus} /><span className="v4-cop-label">New chat</span>
      </button>

      {!collapsed && (
        <label className="v4-cop-search">
          <Icon d={I.search} />
          <input type="search" aria-label="Search chats" placeholder="Search chats" value={query}
            onChange={event => { setQuery(event.target.value); setConfirmDel(null); }} />
        </label>
      )}

      <div className="v4-cop-group v4-cop-chats">
        <div className="v4-cop-head v4-cop-label">Chats</div>
        {collapsed ? (
          <button type="button" className="v4-cop-item" aria-label={`Chats (${chats.length})`} title={`Chats (${chats.length})`} onClick={toggleCollapsed}>
            <Icon d={I.history} /><b className="v4-cop-count">{chats.length}</b>
          </button>
        ) : (
          <ul className="v4-cop-list">
            {!results.length && listStatus === "ready" && <li><span className="v4-hint" role="status">{hasOlder ? "No matches in loaded chats" : "No matching chats"}</span></li>}
            {results.map((c) => (
              <li key={c.id} className={c.id === activeId ? "on" : ""}>
                <button type="button" className="v4-cop-chat" title={c.title} aria-describedby={`chat-status-${c.id}`} aria-current={c.id === activeId} disabled={busy} onClick={() => { setConfirmDel(null); onOpen(c.id); onChoose(); }}>
                  {c.title}
                </button>
                {c.at !== undefined && <time className="v4-cop-time" dateTime={new Date(c.at).toISOString()} title={fullTime(c.at)}>{listTime(c.at)}</time>}
                <span hidden id={`chat-status-${c.id}`}>{chatMeta(c.saved)}</span>
                {confirmDel === c.id ? (
                  <span className="v4-cop-confirm">
                    <button type="button" className="v4-cop-delete-confirm" disabled={busy} onClick={() => {
                      panelRef.current?.focus({ preventScroll: true });
                      setConfirmDel(null);
                      onDelete(c.id);
                    }}>Delete</button>
                    <button type="button" aria-label="Keep chat" ref={element => { if (element && confirmFocus.current) { confirmFocus.current = false; element.focus({ preventScroll: true }); } }}
                      onClick={() => { cancelFocus.current = c.id; setConfirmDel(null); }}>✕</button>
                  </span>
                ) : (
                  <button type="button" className="v4-cop-del" title="Delete chat" disabled={busy} aria-label={`Delete ${c.title}`} ref={element => {
                    if (element && cancelFocus.current === c.id) {
                      cancelFocus.current = null;
                      element.focus({ preventScroll: true });
                    }
                  }} onClick={() => { confirmFocus.current = true; setConfirmDel(c.id); }}><Icon d={I.trash} /></button>
                )}
              </li>
            ))}
          </ul>
        )}
        {!collapsed && (listStatus === "failed" || hasOlder) && (
          <button type="button" className="v4-cop-more" disabled={listStatus === "loading"} onClick={onLoadPage}>
            {listStatus === "failed" ? "Retry loading chats" : listStatus === "loading" ? "Loading…" : "Load older chats"}
          </button>
        )}
        {!collapsed && autoSave === false && (
          <button type="button" className="or-btn v4-cop-save" disabled={!canSave} onClick={onSave}>{saveLabel}</button>
        )}
      </div>

      {cap !== null && left !== null && (
        <div className="v4-cop-meter" title={`${left} of ${cap} Copilot replies left`}>
          {collapsed ? (
            <span className="v4-cop-ring" style={{ ["--pct" as string]: `${Math.round((left / cap) * 100)}%` }}><span>{left}</span></span>
          ) : (
            <>
              <div className="v4-usage-row"><b>Copilot replies</b><span>{left} of {cap} left</span></div>
              <div className="v4-meter"><span style={{ width: `${Math.round(((cap - left) / cap) * 100)}%` }} /></div>
              <span className="v4-hint">Agent tasks use your Studio limits.</span>
            </>
          )}
        </div>
      )}

      <button type="button" className="v4-subcollapse v4-cop-collapse" onClick={toggleCollapsed} aria-expanded={!collapsed} aria-label={collapsed ? "Expand Copilot panel" : "Collapse Copilot panel"} title={collapsed ? "Expand" : "Collapse"}>
        <Icon d={collapsed ? I.right : I.left} /><span className="v4-cop-label">Collapse</span>
      </button>
    </div>
  );
}
