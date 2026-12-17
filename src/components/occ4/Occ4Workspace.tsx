"use client";

import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCVStore } from "@/lib/store/cvStore";
import { useTargetStore } from "@/lib/store/targetStore";
import { persistView } from "@/lib/store/viewStore";
import { looksLikeCV, looksLikeJobDescription } from "@/lib/occ/document-validation";
import { MAX_INTERVIEW_TURNS, type InterviewQuestion, type InterviewFeedback } from "@/lib/occ/interview";
import type { OccAdvice } from "@/lib/occ/recommendations";
import type { CVData } from "@/lib/cv/schema";
import type { ParsedCV } from "@/lib/ingest/parse";
import { cvDataFromParsed } from "@/lib/cv/fromParsed";
import { cvDataToText } from "@/lib/cv/cvDataToText";
import { parseCVText } from "@/lib/ingest/parse";
import { applyReviewed } from "@/lib/ai/cvDiff";
import { exportCVtoPDF } from "@/lib/export/pdf";
import { exportCVtoDocx } from "@/lib/export/docx";
import { cvToPlainText } from "@/lib/export/plaintext";
import { coerceCoverLetter } from "@/lib/ai/coverLetter";
import type { CoverLetter } from "@/lib/cv/coverLetter";
import { createVersion } from "@/app/actions/library";
import { type CvField, patchCvField, writeCvField } from "@/lib/occ/versionPatch";
import type { SavedOccTurn } from "@/lib/occ/conversationSave";
import { publishConversationDeleted, subscribeConversationDeleted } from "@/lib/occ/conversationDeletion";
import { Button } from "@/components/ui/Button";
import { ChatMessage } from "@/components/ui/ChatMessage";
import { CopilotCard } from "@/components/ui/CopilotCard";
import { Diff } from "@/components/ui/Diff";
import { MatchRing } from "@/components/ui/MatchRing";
import { getTemplate } from "@/components/templates/registry";
import { Occ4Review } from "./Occ4Review";
import { Occ4Templates } from "./Occ4Templates";
import { Occ4Library, type SavedDoc } from "./Occ4Library";
import { Occ4Refine } from "./Occ4Refine";
import { Occ4Export } from "./Occ4Export";
import { Occ4Editor } from "./Occ4Editor";
import { Occ4Applications } from "./Occ4Applications";
import { runRefine as refineCv } from "@/lib/v4/refineRun";
import { fetchFeedback, fetchQuestion } from "@/lib/v4/interviewApi";
import { V4CopilotFrame } from "@/components/v4/V4CopilotFrame";
import { V4CopilotPanel } from "@/components/v4/V4CopilotPanel";
import { useUsageStore } from "@/lib/store/usageStore";
import { CHAT_ACTION_LABEL, actionLock, chatAccess, type ActionLock } from "@/lib/v4/copilot";
import type { ChatIntent, ChatReply } from "@/lib/occ/chat";
import "./occ4.css";
import { V4_SIMULATE_HREF, V4_PLAN_HREF } from "@/lib/v4/nav";

/**
 * occ4 — the Career Copilot conversational surface, rebuilt on the Orire design
 * system (parallel to occ2/occ3; occ2's orchestrator and logic are untouched).
 *
 * Slice 2 wires the real backend: it calls the same gated routes occ2 uses —
 * POST /api/occ/advise (grounded AI review) and POST /api/occ/match (deterministic
 * keyword comparison) — with the same request shape, and renders the real
 * responses on the design-system primitives. The product deliberately does NOT
 * produce a hiring score, so the match result is a keyword comparison, not a %.
 *
 * The flow is one working draft: import a CV (structured into a draft), review
 * with Apply, restyle with templates, draft a grounded cover letter, and save
 * the draft as a new private library version — all on the same draft.
 */


type Msg = { id: number; node: ReactNode };
type Intent = "review" | "refine" | "match" | "simulate" | "template" | "interview" | "cover" | "save" | "library" | "export" | "applications" | "default";
type MatchResult = { coverage: number; matched: number; matchedTerms: string[]; unverifiedTerms: string[]; checked: number; disclaimer: string };

// occ4's specialists behave like a model picker. Kept local (not the shared
// OCC_AGENTS) so occ2/occ3 are untouched: Review is Auto, Simulate/Interview/
// Cover are explicit. Selecting one runs it.
type Specialist = "review" | "simulate" | "interview" | "cover";
const DEFAULT_SPECIALIST: Specialist = "review";
const SPECIALISTS: { id: Specialist; label: string; desc: string }[] = [
  { id: "review", label: "CV Review", desc: "Compare your CV with the JD and suggest fixes" },
  { id: "simulate", label: "Simulate", desc: "Model the gap against the JD and score coverage" },
  { id: "interview", label: "Interview Coach", desc: "Practise questions with grounded feedback" },
  { id: "cover", label: "Cover letter", desc: "Draft a grounded letter from your CV" },
];

const Spark = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="var(--or-violet)" strokeWidth="2" aria-hidden>
    <path d="M12 2l2.4 7.4H22l-6 4.5 2.3 7.1L12 16.5 5.7 21l2.3-7.1-6-4.5h7.6z" />
  </svg>
);

// Chips are quick ACTIONS on the draft — specialists (Interview, Cover) live in
// the picker, so they're not duplicated here.
const CHIPS: { label: string; intent: Intent; hint?: string }[] = [
  { label: "Review", intent: "review", hint: "Critique your CV against the JD — advice only, nothing rewritten. Free." },
  { label: "Refine for the JD", intent: "refine", hint: "Rewrite your whole CV in the role's voice as accept/reject diffs. Uses one monthly refine." },
  { label: "Keyword coverage", intent: "match", hint: "Which role keywords appear in your CV — a deterministic check, not a score." },
  { label: "Templates", intent: "template", hint: "Restyle the working draft with a different template." },
  { label: "My library", intent: "library", hint: "Open a saved CV version as the working draft." },
  { label: "Save to library", intent: "save", hint: "Save the working draft as a new version." },
  { label: "Export", intent: "export", hint: "Download the draft as PDF or Word, or copy as text." },
  { label: "Applications", intent: "applications", hint: "Track where each application stands — Saved, Applied, Interview, Offer." },
];

// A conversation is scoped to one CV + JD. occ4 keeps several in memory and
// swaps the full working state when you switch — so you can tailor for a few
// jobs in parallel. (Cross-reload/device persistence of the transcript is a
// follow-up that reuses /api/occ/conversations.)
type ConvMeta = { id: string; title: string; backendId?: string; readOnly?: boolean; saveError?: boolean; conflict?: string };
type ChatWriter = {
  backendId?: string;
  writing: boolean;
  blocked?: boolean;
  next?: () => Promise<void>;
};
type InterviewAttempt = { context: { description: string; cv: string }; index: number; question: string; answer: string };
type ConvSnapshot = {
  messages: Msg[]; agent: Specialist; cv: string; draft: CVData | null; description: string;
  cvFileName: string; roleFileName: string; coverage: number | null; templateId: string;
  intPhase: "idle" | "question" | "feedback"; intIndex: number; intQuestion: InterviewQuestion | null;
  lastStructured: string; transcript: SavedOccTurn[]; cvDocId: string | null;
  feedbackRetry: InterviewAttempt | null;
};

/** Integrated V4 conversation, hosted by the V4 shell. */
export function Occ4Workspace() {
  const [agent, setAgent] = useState<Specialist>(DEFAULT_SPECIALIST);
  const [input, setInput] = useState("");
  const [cv, setCv] = useState("");
  // The working draft — the structured spine every tool reads and writes. When
  // present, review/match run on it (serialized) rather than the raw paste.
  const [draft, setDraft] = useState<CVData | null>(null);
  const [description, setDescription] = useState("");
  const [contextOpen, setContextOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [modeOpen, setModeOpen] = useState(false);
  const modeButtonRef = useRef<HTMLButtonElement>(null);
  const modeMenuRef = useRef<HTMLDivElement>(null);
  const navButtonRef = useRef<HTMLButtonElement>(null);
  const [uploading, setUploading] = useState<null | "cv" | "jobDescription">(null);
  const [uploadError, setUploadError] = useState("");
  const [cvFileName, setCvFileName] = useState("");
  // The saved library version the working CV came from (or was saved as), so a saved chat can bring it back.
  const [cvDocId, setCvDocId] = useState<string | null>(null);
  const [roleFileName, setRoleFileName] = useState("");
  const [intPhase, setIntPhase] = useState<"idle" | "question" | "feedback">("idle");
  const [intIndex, setIntIndex] = useState(0);
  const [intQuestion, setIntQuestion] = useState<InterviewQuestion | null>(null);
  const [feedbackRetry, setFeedbackRetry] = useState<InterviewAttempt | null>(null);
  const interviewLock = useRef(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [editOpenSeq, setEditOpenSeq] = useState(0);
  const [coverage, setCoverage] = useState<number | null>(null);
  const [templateId, setTemplateId] = useState("aurora");
  const descriptionRef = useRef("");
  // Latest draft, so a pushed export card always exports the current CV.
  const liveDraftRef = useRef<CVData | null>(null);
  // Text that produced the current draft, so blurring the paste box or
  // re-uploading the same CV doesn't restructure and re-announce it.
  const lastStructuredRef = useRef("");
  const idRef = useRef(1);
  const threadRef = useRef<HTMLDivElement>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [conversations, setConversations] = useState<ConvMeta[]>([{ id: "c1", title: "New conversation" }]);
  const [activeId, setActiveId] = useState("c1");
  const [transcript, setTranscript] = useState<SavedOccTurn[]>([]);
  const activeChat = conversations.find(c => c.id === activeId);
  const writers = useRef(new Map<string, ChatWriter>());
  const [historyBusy, setHistoryBusy] = useState(false);
  const historyLock = useRef(false);
  const [historyError, setHistoryError] = useState("");
  const [historyLoadFailed, setLoadFailed] = useState(false);
  const loadFailed = historyLoadFailed || !!activeChat?.conflict;
  // An action the user asked for that's waiting on missing CV/JD context. Once
  // both are present it runs automatically (resume effect), so a gated action
  // never dead-ends.
  const [pending, setPending] = useState<Intent | null>(null);
  const router = useRouter();
  const snapshots = useRef<Map<string, ConvSnapshot>>(new Map());
  const convSeq = useRef(1);
  // Last acknowledged transcript and context, keyed by server ID.
  const savedSig = useRef<Map<string, string>>(new Map());
  const savedVersions = useRef<Map<string, string>>(new Map());
  const pendingCreates = useRef<Map<string, { key: string; body: string; sig: string }>>(new Map());
  const deletedBackendIds = useRef(new Set<string>());
  const [deletedIds, setDeletedIds] = useState<ReadonlySet<string>>(() => new Set());
  function markDeleted(id: string) {
    deletedBackendIds.current.add(id);
    setDeletedIds(new Set(deletedBackendIds.current));
  }
  const saveSig = () => JSON.stringify([transcript, cvDocId, roleReady ? description : ""]);

  // Every plan can chat with its own reply allowance. Some actions need a higher plan.
  const plan = useUsageStore((st) => st.summary?.plan);
  const chatUsage = useUsageStore((st) => st.summary?.metrics.chat);
  const access = chatAccess(chatUsage);

  const cvReady = cv.trim().length >= 30;
  const roleReady = description.trim().length >= 30;
  // In-flight work on the active conversation. While busy, navigation between
  // conversations is locked so a resolving run can't write into another thread.
  const busy = running || !!uploading || historyBusy;

  useEffect(() => {
    if (modeOpen) modeMenuRef.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
  }, [modeOpen]);
  useEffect(() => { descriptionRef.current = description; }, [description]);
  useEffect(() => { liveDraftRef.current = draft; }, [draft]);
  // Keep the preview's coverage ring in step with the working draft — recomputes
  // whenever the draft changes (e.g. after an applied rewrite) or a JD arrives.
  useEffect(() => {
    if (!draft || !roleReady) return;
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/occ/match", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ cv: cvDataToText(draft), description: descriptionRef.current }), cache: "no-store",
        });
        const data = await response.json();
        if (!cancelled && response.ok && typeof data.coverage === "number") setCoverage(data.coverage);
      } catch {
        // Keep the last coverage; the draft edit still stands.
      }
    })();
    return () => { cancelled = true; };
  }, [draft, roleReady, description]);

  // `handle` is declared later in render; keep a live ref so the resume effect
  // can dispatch without referencing it before declaration.
  const handleRef = useRef<(intent: Intent, text: string) => void>(() => {});
  // Resume a gated action the moment its context is complete. Set by
  // ensureContext when an action was asked for before the CV/JD existed; here we
  // run it and clear the flag (inside rAF, off the effect body), so the user
  // never has to re-issue the command.
  useEffect(() => {
    if (busy || loadFailed || !pending || !cvReady || !roleReady) return;
    const next = pending;
    const id = requestAnimationFrame(() => {
      setPending(null);
      setContextOpen(false);
      handleRef.current(next, "");
    });
    return () => cancelAnimationFrame(id);
  }, [pending, cvReady, roleReady, busy, loadFailed]);

  useEffect(() => subscribeConversationDeleted(markDeleted), []);

  // On mount, list the user's saved conversations in the sidebar (metadata only).
  // Opening one fetches its transcript on demand.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const r = await fetch("/api/occ/conversations", { cache: "no-store" });
        if (!r.ok) return;
        const data = await r.json();
        const saved: { id: string; title: string }[] = Array.isArray(data.conversations) ? data.conversations : [];
        if (cancelled || !saved.length) return;
        setConversations((cs) => [...cs, ...saved.filter(s => !deletedBackendIds.current.has(s.id) && !cs.some(c => c.backendId === s.id)).map((s) => ({ id: "saved-" + s.id, title: s.title, backendId: s.id, readOnly: true }))]);
      } catch {
        // Offline or not available — just the in-session conversation.
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // Career chats save themselves a moment after each turn (text only). The
  // manual Save chat button is gone for them. Stops on an error until the next turn.
  const autoSave = plan === "career";
  const activeBackendId = activeChat?.backendId;
  const activeDeleted = !!activeBackendId && deletedIds.has(activeBackendId);
  // Deletion hides private content immediately. Wait for any in-flight handler
  // to settle before clearing state so a late reply cannot enter a fresh chat.
  useEffect(() => {
    if (busy || historyLock.current || !conversations.some(c => c.backendId && deletedIds.has(c.backendId))) return;
    const frame = requestAnimationFrame(() => {
      if (historyLock.current) return;
      const removed = conversations.filter(c => c.backendId && deletedIds.has(c.backendId));
      for (const c of removed) {
        snapshots.current.delete(c.id);
        writers.current.delete(c.id);
        pendingCreates.current.delete(c.id);
        if (c.backendId) { savedVersions.current.delete(c.backendId); savedSig.current.delete(c.backendId); }
      }
      const remaining = conversations.filter(c => !c.backendId || !deletedIds.has(c.backendId));
      if (activeDeleted) {
        const id = "c" + (++convSeq.current);
        remaining.unshift({ id, title: "New conversation" });
        setActiveId(id);
        resetActiveState();
        setHistoryError("This conversation was deleted in another session.");
      }
      setConversations(remaining);
    });
    return () => cancelAnimationFrame(frame);
  }, [busy, conversations, deletedIds, activeDeleted]);
  useEffect(() => {
    if (!autoSave || busy || activeDeleted || loadFailed || transcript.length === 0 || activeChat?.saveError) return;
    const t = setTimeout(() => void saveActive(), 1500);
    return () => clearTimeout(t);
    // saveActive reads the latest state through its own closure on each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSave, busy, activeDeleted, loadFailed, transcript, activeChat?.saveError, activeBackendId, activeId, cvDocId, description]);

  function captureSnapshot(): ConvSnapshot {
    return { messages, agent, cv, draft, description, cvFileName, roleFileName, coverage, templateId, intPhase, intIndex, intQuestion, lastStructured: lastStructuredRef.current, transcript, cvDocId, feedbackRetry };
  }
  function resetActiveState() {
    setLoadFailed(false); setInput("");
    setMessages([]); setAgent(DEFAULT_SPECIALIST); setCv(""); setCvDocId(null); setDraft(null); setDescription("");
    setCvFileName(""); setRoleFileName(""); setCoverage(null); setTemplateId("aurora");
    setIntPhase("idle"); setIntIndex(0); setIntQuestion(null); setFeedbackRetry(null); lastStructuredRef.current = "";
    setContextOpen(false); setPreviewOpen(false); setEditMode(false); setUploadError(""); setTranscript([]); setPending(null);
  }
  function applySnapshot(s: ConvSnapshot) {
    setLoadFailed(false); setInput(s.feedbackRetry?.answer ?? "");
    setMessages(s.messages); setAgent(s.agent); setCv(s.cv); setCvDocId(s.cvDocId); setDraft(s.draft); setDescription(s.description);
    setCvFileName(s.cvFileName); setRoleFileName(s.roleFileName); setCoverage(s.coverage); setTemplateId(s.templateId);
    setIntPhase(s.intPhase); setIntIndex(s.intIndex); setIntQuestion(s.intQuestion); setFeedbackRetry(s.feedbackRetry); lastStructuredRef.current = s.lastStructured;
    setUploadError(""); setTranscript(s.transcript); setEditMode(false); setPending(null);
  }
  // A conversation counts as empty when it's a local (unsaved) one the user
  // hasn't interacted with yet — no transcript turns. Saved conversations
  // never qualify. The active one reads live state; others read their snapshot.
  function isEmptyConversation(id: string): boolean {
    const c = conversations.find((x) => x.id === id);
    if (!c || c.readOnly || c.backendId) return false;
    if (id === activeId) return transcript.length === 0;
    const snap = snapshots.current.get(id);
    return !snap || snap.transcript.length === 0;
  }
  function stashActiveChat() {
    if (historyLoadFailed) return;
    snapshots.current.set(activeId, captureSnapshot());
    // Switching cancels the debounce timer. Flush the outgoing chat without waiting.
    if (!activeChat?.saveError) saveActive();
  }
  function newConversation() {
    setNavOpen(false);
    setHistoryError("");
    if (busy || activeDeleted || historyLock.current) return;
    // Don't stack empty conversations: if the current one is untouched, stay on
    // it; otherwise reuse any existing empty one before creating a fresh one.
    if (isEmptyConversation(activeId)) return;
    const existingEmpty = conversations.find((c) => c.id !== activeId && isEmptyConversation(c.id));
    if (existingEmpty) return switchConversation(existingEmpty.id);
    stashActiveChat();
    const id = "c" + (++convSeq.current);
    setConversations((cs) => [...cs, { id, title: "New conversation" }]);
    setActiveId(id);
    resetActiveState();
  }
  // Delete a conversation. Local ones just drop from the list + snapshots;
  // saved ones are also removed server-side (userId-scoped). The active one is
  // replaced by the next in the list, and we always keep at least one.
  async function deleteConversation(id: string) {
    if (busy || historyLock.current) return;
    const c = conversations.find((x) => x.id === id);
    if (!c) return;
    setHistoryError("");
    const pendingCreate = pendingCreates.current.get(id);
    const backendId = writers.current.get(id)?.backendId ?? c.backendId;
    if (backendId || pendingCreate) {
      historyLock.current = true;
      setHistoryBusy(true);
      try {
        const url = backendId ? `/api/occ/conversations/${encodeURIComponent(backendId)}` : `/api/occ/conversations?createKey=${encodeURIComponent(pendingCreate!.key)}`;
        const response = await fetch(url, { method: "DELETE" });
        if (!response.ok && !(backendId && response.status === 404)) throw new Error("Delete failed");
        const deleted = backendId ?? (await response.json()).id;
        if (typeof deleted === "string") {
          deletedBackendIds.current.add(deleted);
          publishConversationDeleted(deleted);
        }
      } catch {
        setHistoryError("Could not delete this conversation. Your chat has been kept; retry or reload.");
        return;
      } finally {
        historyLock.current = false;
        setHistoryBusy(false);
      }
    }
    writers.current.delete(id);
    snapshots.current.delete(id);
    pendingCreates.current.delete(id);
    savedSig.current.delete(backendId ?? id);
    if (backendId) savedVersions.current.delete(backendId);
    const remaining = conversations.filter((x) => x.id !== id && (!x.backendId || !deletedBackendIds.current.has(x.backendId)));
    if (remaining.length === 0) {
      const nid = "c" + (++convSeq.current);
      setConversations([{ id: nid, title: "New conversation" }]);
      setActiveId(nid);
      resetActiveState();
      return;
    }
    // A different chat may have finished its first save during the DELETE.
    setConversations(cs => cs.filter(x => x.id !== id && (!x.backendId || !deletedBackendIds.current.has(x.backendId))));
    if (id === activeId) {
      const next = remaining[0];
      setActiveId(next.id);
      const snap = snapshots.current.get(next.id);
      if (snap) applySnapshot(snap);
      else { resetActiveState(); if (next.backendId) void loadSavedTranscript(next.backendId); }
    }
  }
  function switchConversation(id: string) {
    setNavOpen(false);
    setHistoryError("");
    // Don't switch mid-run: a conversation's in-flight result must land in its
    // own thread, never leak into another. The composer is already locked while
    // busy; this locks navigation for the same reason.
    if (busy || activeDeleted || historyLock.current) return;
    if (id === activeId) return;
    const candidate = conversations.find(c => c.id === id);
    if (!candidate || (candidate.backendId && deletedBackendIds.current.has(candidate.backendId))) return;
    stashActiveChat();
    const snap = snapshots.current.get(id);
    const target = conversations.find((c) => c.id === id);
    setActiveId(id);
    if (snap) {
      applySnapshot(snap);
    } else {
      resetActiveState();
      // A saved conversation opened for the first time: load its transcript
      // (plus the CV version and job it used, when saved).
      if (target?.backendId) void loadSavedTranscript(target.backendId);
    }
  }
  async function loadSavedTranscript(backendId: string) {
    historyLock.current = true;
    setHistoryBusy(true);
    try {
      const r = await fetch(`/api/occ/conversations/${encodeURIComponent(backendId)}`, { cache: "no-store" });
      if (r.status === 404) { markDeleted(backendId); return; }
      if (!r.ok) throw new Error("Load failed");
      const data = await r.json();
      if (deletedBackendIds.current.has(backendId)) return;
      if (typeof data.conversation?.updatedAt !== "string") throw new Error("Missing conversation version");
      savedVersions.current.set(backendId, data.conversation.updatedAt);
      const msgs: { sender: string; text: string }[] = Array.isArray(data.conversation?.messages) ? data.conversation.messages : [];
      setTranscript(msgs.map((m) => ({ role: m.sender === "you" ? "you" : "OCC", text: m.text })));
      // Bring back what the chat was about: the saved CV version and the job description.
      const ctx = data.context as { jobDescription?: string | null; cvDocumentId?: string | null; cv?: SavedDoc | null } | undefined;
      const job = typeof ctx?.jobDescription === "string" && ctx.jobDescription.trim().length >= 30 ? ctx.jobDescription : "";
      const doc = ctx?.cv ?? null;
      if (job) { setDescription(job); setRoleFileName(""); }
      if (doc) openVersion(doc, true);
      // Restoration notice is presentation only; never insert it into saved history.
      savedSig.current.set(backendId, JSON.stringify([msgs.map(m => ({ role: m.sender === "you" ? "you" : "OCC", text: m.text })), doc?.id ?? null, job]));
      push(<ChatMessage role="bot">{restoredNote(!!doc, !!job, !!ctx?.cvDocumentId && !doc, doc?.title)}</ChatMessage>);
      for (const m of msgs) {
        push(
          <ChatMessage role={m.sender === "you" ? "user" : "bot"} avatar={m.sender === "you" ? "You" : undefined}>
            {m.text}
          </ChatMessage>,
        );
      }
    } catch {
      setLoadFailed(true);
      setHistoryError("Could not load this conversation. Reload before continuing.");
    } finally {
      historyLock.current = false;
      setHistoryBusy(false);
    }
  }
  // Only serialize writes for the same chat. A newer snapshot supersedes
  // any queued snapshot, but must use the version returned by the current POST.
  function saveActive() {
    if (!autoSave || busy || activeDeleted || loadFailed || historyLock.current || !transcript.length) return;
    const writer: ChatWriter = writers.current.get(activeId) ?? { backendId: activeBackendId, writing: false };
    if (writer.blocked) return;
    writers.current.set(activeId, writer);
    if (writer.writing) {
      writer.next = () => writeSnapshot(writer);
      return;
    }
    void writeSnapshot(writer);
  }

  async function writeSnapshot(writer: ChatWriter) {
    const current = () => writers.current.get(activeId) === writer;
    const id = writer.backendId;
    if (!current() || writer.blocked || (id && deletedBackendIds.current.has(id))) return;
    const latest = saveSig();
    if (id && savedSig.current.get(id) === latest && !activeChat?.saveError) return;
    writer.writing = true;
    const title = activeChat && activeChat.title !== "New conversation" ? activeChat.title : (transcript[0]?.text.slice(0, 60) || "Conversation");
    try {
      const payload = {
        id, expectedUpdatedAt: id ? savedVersions.current.get(id) : undefined,
        title, primaryAgent: "review", usedAgents: ["review"], turns: transcript,
        context: { cvDocumentId: cvDocId, jobDescription: roleReady ? description : null },
      };
      let sig = latest;
      let body = JSON.stringify(payload);
      if (!id) {
        let pendingCreate = pendingCreates.current.get(activeId);
        if (!pendingCreate) {
          const key = crypto.randomUUID();
          pendingCreate = { key, body: JSON.stringify({ ...payload, createKey: key }), sig };
          pendingCreates.current.set(activeId, pendingCreate);
        }
        ({ body, sig } = pendingCreate);
      }
      const r = await fetch("/api/occ/conversations", {
        method: "POST", headers: { "Content-Type": "application/json" }, body,
      });
      const data = await r.json();
      if (!current() || (id && deletedBackendIds.current.has(id))) return;
      if (r.status === 404 && id) return markDeleted(id);
      if (r.status === 409 || r.status === 404) {
        writer.blocked = true;
        const conflict = r.status === 404
          ? "This conversation was deleted in another session. Reload to refresh history."
          : "This conversation changed in another session. Your unsaved work is still here. Copy it before reloading.";
        setConversations(cs => cs.map(c => c.id === activeId ? { ...c, conflict } : c));
        return;
      }
      if (!r.ok || typeof data?.id !== "string" || typeof data?.updatedAt !== "string") throw new Error("Save failed");
      const backendId = data.id as string;
      writer.backendId = backendId;
      pendingCreates.current.delete(activeId);
      savedVersions.current.set(backendId, data.updatedAt);
      savedSig.current.set(backendId, sig);
      if (!id || activeChat?.saveError) {
        setConversations(cs => cs.map(c => c.id === activeId ? { ...c, backendId, saveError: false } : c));
      }
      if (deletedBackendIds.current.has(backendId)) return markDeleted(backendId);
      // A lost create acknowledgement must replay the original payload first.
      if (sig !== latest) writer.next ??= () => writeSnapshot(writer);
    } catch {
      if (current() && !writer.next) setConversations(cs => cs.map(c => c.id === activeId ? { ...c, saveError: true } : c));
    } finally {
      writer.writing = false;
      const next = writer.next;
      writer.next = undefined;
      if (next) void next();
    }
  }

  function push(node: ReactNode) {
    const id = idRef.current++;
    setMessages((m) => [...m, { id, node }]);
    requestAnimationFrame(() => {
      if (threadRef.current) threadRef.current.scrollTop = threadRef.current.scrollHeight;
    });
  }
  // Keep a text transcript (you/OCC turns) for persistence — alongside the rich
  // card messages, which aren't serialised. Capped to the save limits.
  const logTurn = (role: "you" | "OCC", text: string) => {
    setConversations(cs => cs.some(c => c.id === activeId && c.saveError)
      ? cs.map(c => c.id === activeId ? { ...c, saveError: false } : c) : cs);
    setTranscript((t) => (t.length >= 100 ? t : [...t, { role, text: text.slice(0, 2500) }]));
  };
  const sayUser = (text: string) => { logTurn("you", text); push(<ChatMessage role="user" avatar="You">{text}</ChatMessage>); };
  const sayBot = (text: string) => { logTurn("OCC", text); push(<ChatMessage role="bot">{text}</ChatMessage>); };

  // What each action does, phrased for the "add context first" prompt.
const INTENT_VERB: Partial<Record<Intent, string>> = {
    review: "review your CV against it",
    refine: "refine your whole CV for it",
    match: "score your keyword coverage",
    simulate: "simulate the gap",
    cover: "draft a cover letter tailored to it",
    interview: "run the interview",
    template: "fit it to a template",
  };
  // Gate an action on the CV + JD context. When something's missing, remember
  // the action, open the context panel, and say exactly what to add — the action
  // then runs itself once both are present (see the resume effect below). This is
  // what keeps "Refine" from dead-ending: it collects the JD and continues,
  // instead of telling you to add it and leaving you to re-click. Returns true
  // when the context is already complete.
  function ensureContext(intent: Intent): boolean {
    const needCv = !cvReady, needJd = !roleReady;
    if (!needCv && !needJd) return true;
    setPending(intent);
    setContextOpen(true);
    const what = needCv && needJd ? "your CV and the job description" : needCv ? "your CV" : "the job description";
    sayBot(`Add ${what} and I'll ${INTENT_VERB[intent] ?? "continue"} — paste it below or use “Add CV & JD”.`);
    return false;
  }
  // Refine — a full-CV, JD-tailored rewrite. Reuses the studio's metered,
  // plan-gated flow: authorizeRefineRun consumes one monthly refine and mints a
  // run token that /api/ai/refine requires. The refined CV is grounded, diffed
  // against the draft, and the user accepts/rejects each change before applying.
  async function runRefine() {
    if (!ensureContext("refine")) return;
    if (!draft) return sayBot("One moment — re-open or re-upload your CV so I can structure it first.");
    setRunning(true);
    sayBot("Refining your whole CV against the JD… this uses one of your monthly refines.");
    try {
      const outcome = await refineCv(draft, description);
      if (outcome.kind !== "changes") return sayBot(outcome.message);
      const { before, after, changes } = outcome;
      push(<CardRow><Occ4Refine changes={changes} onApply={(rejected) => applyRefine(before, after, rejected)} /></CardRow>);
    } finally {
      setRunning(false);
    }
  }
  function applyRefine(before: CVData, after: CVData, rejected: Set<string>): boolean {
    const current = liveDraftRef.current;
    if (!current || JSON.stringify(current) !== JSON.stringify(before)) return false;
    const next = applyReviewed(before, after, rejected);
    const text = cvDataToText(next);
    liveDraftRef.current = next;
    setDraft(next);
    setCv(text);
    lastStructuredRef.current = text;
    setPreviewOpen(true);
    sayBot("Applied your accepted changes to the working draft. Save it to your library when you're happy with it.");
    return true;
  }

  async function runReview(goal: string) {
    if (!ensureContext("review")) return;
    setRunning(true);
    sayBot("Reviewing your CV against the JD…");
    try {
      const cvText = draft ? cvDataToText(draft) : cv;
      const response = await fetch("/api/occ/advise", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cv: cvText, description, goal: goal.slice(0, 300), saveRun: false, useSavedProfile: false }),
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(typeof data.error === "string" ? data.error : data.error?.message ?? "OCC could not analyse your CV.");
      }
      push(<CardRow><Occ4Review advice={data.advice as OccAdvice} draft={draft} onApply={handleApply} /></CardRow>);
    } catch (e) {
      sayBot(e instanceof Error ? e.message : "The review failed. Please try again.");
    } finally {
      setRunning(false);
    }
  }

  async function runMatch() {
    if (!ensureContext("match")) return;
    setRunning(true);
    sayBot("Comparing the role's keywords against your CV…");
    try {
      const cvText = draft ? cvDataToText(draft) : cv;
      const response = await fetch("/api/occ/match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cv: cvText, description }),
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not compare the documents.");
      push(<CardRow>{renderMatch(data as MatchResult)}</CardRow>);
    } catch (e) {
      sayBot(e instanceof Error ? e.message : "The comparison failed. Please try again.");
    } finally {
      setRunning(false);
    }
  }

  // Apply an approved review rewrite straight into the working draft, then open
  // the preview. Client-side only — saving a version is a later step. Uses a
  // functional update so "Apply all" chains patches instead of clobbering them;
  // the coverage ring refreshes from the effect above.
  function handleApply(field: CvField, expected: string, replacement: string): boolean {
    const current = liveDraftRef.current;
    if (!current) return false;
    const next = patchCvField(current, field, expected, replacement);
    if (!next) return false;
    // Keep the live reference current for multiple approvals in one click.
    liveDraftRef.current = next;
    setDraft(next);
    setPreviewOpen(true);
    return true;
  }

  // Free inline edit from the preview's edit mode.
  function handleInlineEdit(field: CvField, text: string) {
    setDraft((prev) => (prev ? writeCvField(prev, field, text) ?? prev : prev));
  }
  function toggleEdit() {
    setEditMode((on) => {
      if (!on) setEditOpenSeq((s) => s + 1);
      return !on;
    });
    setPreviewOpen(true);
  }

  // Hand off to the full Studio — load the working draft (and, for Simulate, the
  // JD) into the shared store, remember which surface to land on, and navigate.
  // The shared CV store is persisted, so the draft survives the route change; the
  // view is restored from sessionStorage by WorkspaceApp on mount.
  function sameCv(a: CVData, b: CVData): boolean {
    return a.basics.fullName === b.basics.fullName
      && a.basics.summary === b.basics.summary
      && a.experience.length === b.experience.length;
  }
  function goToStudio(view: "target" | "edit") {
    if (!draft) return;
    const store = useCVStore.getState();
    store.loadCV(draft);
    store.setTemplate(templateId);
    if (view === "target" && roleReady) useTargetStore.getState().setJd(description);
    persistView(view);
    router.push("/");
  }
  // Open in Studio, confirming first only when a *different* CV is already open
  // there (the user's choice: converge on one shared CV, but never silently
  // overwrite). A fresh/empty Studio proceeds straight through.
  function openInStudio(view: "target" | "edit") {
    if (!draft) return;
    const studio = useCVStore.getState();
    if (studio.started && !sameCv(studio.cv, draft)) {
      push(<CardRow>{renderStudioHandoff(view, () => goToStudio(view))}</CardRow>);
      return;
    }
    goToStudio(view);
  }

  // Structure pasted CV text into the working draft in-browser (same heuristic
  // parser the upload path uses) when the paste box loses focus — so paste users
  // get the connected flow, not just PDF/DOCX uploaders. Skips re-announcing the
  // same text.
  function structurePastedCv() {
    const text = cv.trim();
    if (text.length < 50 || !looksLikeCV(text) || text === lastStructuredRef.current) return;
    const built = cvDataFromParsed(parseCVText(text));
    lastStructuredRef.current = text;
    setDraft(built);
    push(<CardRow>{renderDraftCard(built, "pasted CV")}</CardRow>);
  }

  // Templates are an action on the draft, not a specialist: the picker restyles
  // the working draft live in the preview. Needs a structured draft to render.
  function runTemplates() {
    if (!draft) {
      sayBot("Import a CV (PDF or DOCX) first and I'll preview it in any template.");
      return;
    }
    setPreviewOpen(true);
    push(<CardRow><Occ4Templates current={templateId} onPick={handlePickTemplate} /></CardRow>);
  }
  function handlePickTemplate(id: string) {
    setTemplateId(id);
    setPreviewOpen(true);
  }

  // Cover letter — reuses the server-keyed, plan-gated /api/ai/cover-letter with
  // the working draft as the grounding CV, so the letter can only restate facts
  // already in the draft.
  // Simulate the gap — reuses the deterministic keyword match and reframes it as
  // a gap view (covered vs missing terms + a coverage reading). Honest by design:
  // it's keyword overlap with the role, never an AI hiring prediction.
  async function runSimulate() {
    if (!ensureContext("simulate")) return;
    setRunning(true);
    sayBot("Modelling the gap between your CV and the role…");
    try {
      const cvText = draft ? cvDataToText(draft) : cv;
      const response = await fetch("/api/occ/match", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cv: cvText, description }), cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok) return sayBot(typeof data?.error === "string" ? data.error : "Couldn't run the simulation — try again in a moment.");
      const result = data as MatchResult;
      setCoverage(result.coverage);
      push(<CardRow>{renderSimulate(result, () => openInStudio("target"))}</CardRow>);
    } catch {
      sayBot("Couldn't reach the simulation service. Try again in a moment.");
    } finally {
      setRunning(false);
    }
  }

  async function runCover() {
    if (!ensureContext("cover")) return;
    if (!draft) return sayBot("One moment — re-open or re-upload your CV so I can ground the cover letter in it.");
    setRunning(true);
    sayBot("Drafting a cover letter grounded in your CV…");
    try {
      const response = await fetch("/api/ai/cover-letter", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cv: draft, jobDescription: description }), cache: "no-store",
      });
      const data = await response.json();
      if (!data?.ok) {
        return sayBot(typeof data?.error?.message === "string" ? data.error.message : "Couldn't draft the cover letter — try again in a moment.");
      }
      const letter = coerceCoverLetter(typeof data.raw === "string" ? data.raw : "");
      push(<CardRow>{renderCover(letter)}</CardRow>);
      sayBot("Grounded in your draft. When you're happy with the CV, save it to your library.");
    } catch {
      sayBot("Couldn't reach the cover-letter service. Try again in a moment.");
    } finally {
      setRunning(false);
    }
  }

  // Save — persists the working draft as a NEW private library version (never the
  // active editor CV: makeActive=false), carrying the chosen template.
  // In-chat export of the working draft, via the studio's export functions.
  // PDF rasterises the hidden off-screen #cv-paper render; Word and text are
  // built from the CVData directly.
  const exportFileName = (c: CVData) => `${c.basics.fullName.trim() || "cv"} CV`;
  async function exportPdf() {
    const c = liveDraftRef.current;
    if (!c) return false;
    return exportCVtoPDF("continuous", exportFileName(c), c);
  }
  async function exportDocx() {
    const c = liveDraftRef.current;
    if (!c) return false;
    return exportCVtoDocx(exportFileName(c), c);
  }
  async function copyDraftText() {
    const c = liveDraftRef.current;
    if (!c) return false;
    try { await navigator.clipboard.writeText(cvToPlainText(c)); return true; } catch { return false; }
  }
  function runApplications() {
    push(<CardRow><Occ4Applications seedRole={draft?.basics.title.trim() || ""} /></CardRow>);
  }
  function runExport() {
    if (!draft) return sayBot("Nothing to export yet — add or open a CV first.");
    push(<CardRow><Occ4Export onPdf={exportPdf} onDocx={exportDocx} onCopy={copyDraftText} /></CardRow>);
  }

  // Library — browse saved CV versions and open one as the working draft,
  // closing the Save → retrieve loop.
  async function runLibrary() {
    setRunning(true);
    sayBot("Fetching your saved CVs…");
    try {
      const response = await fetch("/api/occ/versions", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) return sayBot(typeof data?.error === "string" ? data.error : "Couldn't load your library — try again in a moment.");
      const docs = (Array.isArray(data.documents) ? data.documents : []) as SavedDoc[];
      push(<CardRow><Occ4Library docs={docs} onOpen={(d) => openVersion(d)} /></CardRow>);
    } catch {
      sayBot("Couldn't reach your library. Try again in a moment.");
    } finally {
      setRunning(false);
    }
  }
  function openVersion(doc: SavedDoc, quiet = false) {
    setCvDocId(doc.id);
    const text = cvDataToText(doc.data);
    setDraft(doc.data);
    setTemplateId(doc.template || "aurora");
    setCv(text);
    lastStructuredRef.current = text;
    setCvFileName(doc.title);
    setPreviewOpen(true);
    if (!quiet) sayBot(`Loaded “${doc.title}” as your working draft. Add a job description and I'll review or simulate against it.`);
  }

  async function runSave() {
    if (!draft) return sayBot("There's no working draft to save yet — import a CV first.");
    setRunning(true);
    sayBot("Saving your draft as a new library version…");
    try {
      const name = draft.basics.fullName.trim();
      const title = name ? `${name} — tailored CV` : "OCC tailored CV";
      const res = await createVersion({ title, template: templateId, data: draft, baseline: null, makeActive: false });
      if (!res.ok) {
        return sayBot(res.reason === "unauthenticated" ? "You'll need to sign in to save to your library." : "Couldn't save the version — try again in a moment.");
      }
      setCvDocId(res.id);
      push(<CardRow>{renderSaved(title)}</CardRow>);
    } catch {
      sayBot("Couldn't save the version. Try again in a moment.");
    } finally {
      setRunning(false);
    }
  }

  const interviewCtx = { description, cv: cvReady ? cv : "" };

  async function askQuestion(index: number) {
    if (busy || interviewLock.current || !ensureContext("interview")) return;
    interviewLock.current = true;
    setFeedbackRetry(null);
    setAgent("interview");
    setRunning(true);
    sayBot(index === 0 ? "Let's practise — here's your first question." : "Next question coming up.");
    try {
      const q = await fetchQuestion(interviewCtx, index);
      setIntQuestion(q);
      setIntIndex(index);
      setIntPhase("question");
      push(<CardRow>{questionCard(q, index)}</CardRow>);
    } catch (e) {
      sayBot(e instanceof Error ? e.message : "Interview coaching failed. Please try again.");
    } finally {
      interviewLock.current = false;
      setRunning(false);
    }
  }

  async function submitAnswer(answer: string, retry?: InterviewAttempt) {
    const q = intQuestion;
    if (!q || busy || interviewLock.current) return;
    const attempt = retry ?? { context: interviewCtx, index: intIndex, question: q.question, answer };
    interviewLock.current = true;
    setFeedbackRetry(null);
    setInput("");
    setRunning(true);
    try {
      const feedback = await fetchFeedback(attempt.context, attempt.index, attempt.question, attempt.answer);
      setIntPhase("feedback");
      push(<CardRow>{feedbackCard(feedback, attempt.index, attempt.answer)}</CardRow>);
    } catch (e) {
      sayBot(e instanceof Error ? e.message : "Interview coaching failed. Please try again.");
      setFeedbackRetry(attempt);
      setInput(attempt.answer);
    } finally {
      interviewLock.current = false;
      setRunning(false);
    }
  }

  function nextQuestion() {
    if (intIndex + 1 >= MAX_INTERVIEW_TURNS) {
      setIntPhase("idle");
      sayBot("That's all five topics — nice work. Switch to CV Review when you're ready to tailor your CV.");
      return;
    }
    void askQuestion(intIndex + 1);
  }

  function questionCard(q: InterviewQuestion, index: number): ReactNode {
    return (
      <CopilotCard title={`Interview question ${index + 1} of ${MAX_INTERVIEW_TURNS}`} icon={<Spark />}>
        <p className="occ4-advice-summary">{q.question}</p>
        <p className="occ4-int-focus">Focus · {q.focus}</p>
        {q.answerStarters && (
          <div className="occ4-starters">
            <b>Ways in</b>
            <ul>
              <li>{q.answerStarters[0]}</li>
              <li>{q.answerStarters[1]}</li>
            </ul>
          </div>
        )}
        <p className="occ4-disclaimer">Type your answer below and press send. Starters are examples — use your own real experience.</p>
      </CopilotCard>
    );
  }

  function feedbackCard(fb: InterviewFeedback, index: number, answer: string): ReactNode {
    const last = index + 1 >= MAX_INTERVIEW_TURNS;
    return (
      <CopilotCard
        title="Feedback"
        icon={<Spark />}
        footer={
          <Button variant="primary" size="sm" onClick={nextQuestion}>
            {last ? "Finish" : "Next question"}
          </Button>
        }
      >
        <div className="occ4-fb">
          <p>
            <b className="occ4-fb-ok">Strength</b> {fb.strength}
          </p>
          <p>
            <b className="occ4-fb-warn">Improve</b> {fb.improvement}
          </p>
          {fb.example && (
            <p>
              <b className="occ4-fb-mute">Example</b> {fb.example}
            </p>
          )}
        </div>
        {fb.betterWording && (
          <Diff
            heading="Clearer wording"
            grounded={fb.wordingStatus === "grounded"}
            oldText={answer}
            newText={fb.betterWording}
            why={fb.whyBetter ?? undefined}
          />
        )}
        <p className="occ4-rec-q">Follow-up · {fb.followUp}</p>
      </CopilotCard>
    );
  }

  function handle(intent: Intent, text: string) {
    if (busy || loadFailed || historyLock.current) return;
    // The v4 Copilot follows the CV Studio's plan rules, however the action was asked for.
    const lock = intent in CHAT_ACTION_LABEL ? actionLock(plan, intent as ChatIntent) : null;
    if (lock) return push(<CardRow>{renderActionLock(CHAT_ACTION_LABEL[intent as ChatIntent], lock)}</CardRow>);
    if (intent === "simulate") return push(<CardRow>{renderSimulateHandoff()}</CardRow>);
    if (intent === "review") return void runReview(text);
    if (intent === "refine") return void runRefine();
    if (intent === "match") return void runMatch();
    if (intent === "template") return runTemplates();
    if (intent === "interview") return void askQuestion(0);
    if (intent === "cover") return void runCover();
    if (intent === "save") return void runSave();
    if (intent === "library") return void runLibrary();
    if (intent === "export") return runExport();
    if (intent === "applications") return runApplications();
    return void runChat(text);
  }
  useEffect(() => { handleRef.current = handle; });

  // A message no keyword matched: ask the Copilot (Career only, one coach run).
  async function runChat(text: string) {
    if (access !== "ok") return push(<CardRow>{renderNoReplies(chatUsage?.cap ?? null, plan === "pro")}</CardRow>);
    setRunning(true);
    try {
      const response = await fetch("/api/occ/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          // send() queues the new user turn; this render still holds only prior turns.
          history: transcript,
          ...(cvReady ? { cv } : {}),
          ...(roleReady ? { description } : {}),
        }),
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok) {
        if (data?.code === "no-runs") return push(<CardRow>{renderNoReplies(chatUsage?.cap ?? null, plan === "pro")}</CardRow>);
        throw new Error(typeof data?.error === "string" ? data.error : "The Copilot is unavailable right now.");
      }
      const { reply, intent } = data as ChatReply;
      sayBot(reply);
      if (intent) push(<CardRow>{renderChatSuggestion(intent, (i) => handleRef.current(i, CHAT_ACTION_LABEL[i]))}</CardRow>);
      void useUsageStore.getState().refresh();
    } catch (e) {
      sayBot(e instanceof Error ? e.message : "The Copilot is unavailable right now. Try again in a moment.");
    } finally {
      setRunning(false);
    }
  }

  function send(text: string, intent?: Intent) {
    const value = text.trim();
    if (!value || busy || loadFailed || historyLock.current || interviewLock.current) return;
    if (!intent && agent === "interview" && feedbackRetry && value === feedbackRetry.answer) {
      return void submitAnswer(value, feedbackRetry);
    }
    sayUser(value);
    // Name the conversation from its first message.
    setConversations((cs) => cs.map((c) => (c.id === activeId && c.title === "New conversation" ? { ...c, title: value.length > 40 ? value.slice(0, 40) + "…" : value } : c)));
    // An explicit action (a chip or a panel button) always wins. Otherwise the
    // selected specialist/mode routes the message — except CV Review, which is
    // Auto: it classifies the message by what you actually asked for.
    if (intent) return handle(intent, value);
    // Waiting on context (a gated action set `pending`)? Treat a pasted JD or CV
    // as the missing input instead of a command, then the resume effect fires the
    // action the user originally asked for.
    if (pending) {
      if (!roleReady && looksLikeJobDescription(value)) {
        setDescription(value); setRoleFileName("");
        return sayBot("Got the job description — using it for this conversation.");
      }
      if (!cvReady && looksLikeCV(value)) {
        setCv(value); setCvDocId(null);
        const built = cvDataFromParsed(parseCVText(value));
        lastStructuredRef.current = value;
        setDraft(built);
        return push(<CardRow>{renderDraftCard(built, "pasted CV")}</CardRow>);
      }
    }
    if (agent === "interview") {
      if (intPhase === "question") return void submitAnswer(value);
      if (intPhase === "feedback") return sayBot("Tap “Next question” to continue, or switch to CV Review.");
      return void askQuestion(0);
    }
    if (agent === "simulate") return void runSimulate();
    if (agent === "cover") return void runCover();
    handle(classify(value), value);
  }

  // Upload an existing CV / JD (PDF, DOCX, TXT) and extract its text via the same
  // /api/parse route occ2 uses — for users who don't have their CV as plain text.
  async function uploadDocument(kind: "cv" | "jobDescription", event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || busy || loadFailed || historyLock.current) return;
    const ext = file.name.split(".").pop()?.toLowerCase();
    if (!ext || !["pdf", "docx", "txt"].includes(ext)) {
      setUploadError("Upload a PDF, DOCX or TXT document.");
      return;
    }
    const maxBytes = ext === "txt" ? 1024 * 1024 : 15 * 1024 * 1024;
    if (file.size === 0 || file.size > maxBytes) {
      setUploadError(ext === "txt" ? "TXT files must be under 1 MB." : "PDF and DOCX files must be under 15 MB.");
      return;
    }
    setUploading(kind);
    setUploadError("");
    try {
      let extracted: string;
      // When the parser can structure the document, keep its ParsedCV so a CV
      // upload becomes an editable working draft, not just a text blob.
      let structured: ParsedCV | null = null;
      if (ext === "txt") {
        extracted = await file.text();
      } else {
        const form = new FormData();
        form.append("files", file);
        const response = await fetch("/api/parse", { method: "POST", body: form, cache: "no-store" });
        const payload = await response.json();
        if (!response.ok) throw new Error(typeof payload.error === "string" ? payload.error : "Could not read this document.");
        const parsed = payload.files?.[0];
        if (parsed?.error || typeof parsed?.text !== "string") throw new Error(parsed?.error || "Could not extract document text.");
        extracted = parsed.text;
        structured = (parsed.parsed ?? null) as ParsedCV | null;
      }
      const limit = kind === "cv" ? 30000 : 15000;
      const text = extracted.trim();
      if (text.length < 30) throw new Error("Not enough readable text found. Try a text-based PDF, DOCX or TXT file.");
      if (text.length > limit) throw new Error(`Document text exceeds the ${limit.toLocaleString()} character limit. Please shorten it.`);
      if (kind === "cv" && !looksLikeCV(text)) throw new Error("This document does not look like a CV. Upload a résumé showing work experience, skills or education.");
      if (kind === "jobDescription" && !looksLikeJobDescription(text)) throw new Error("This does not look like a job description. Upload a role with responsibilities or requirements.");
      if (kind === "cv") {
        setCv(text); setCvDocId(null);
        setCvFileName(file.name);
        // PDF/DOCX carry a parsed structure from /api/parse; a TXT upload is
        // structured in-browser with the same heuristic parser.
        const built = cvDataFromParsed(structured ?? parseCVText(text));
        lastStructuredRef.current = text;
        setDraft(built);
        push(<CardRow>{renderDraftCard(built, file.name)}</CardRow>);
      } else {
        setDescription(text);
        setRoleFileName(file.name);
      }
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "Could not read that document.");
    } finally {
      setUploading(null);
    }
  }

  const DraftTemplate = draft ? getTemplate(templateId).Component : null;

  const panel = (
    <V4CopilotPanel
      chats={conversations.filter(c => !c.backendId || !deletedIds.has(c.backendId)).map((c) => ({ id: c.id, title: c.title, saved: !!c.backendId }))}
      activeId={activeId}
      busy={busy || activeDeleted}
      onNew={newConversation}
      onOpen={switchConversation}
      onDelete={(id) => void deleteConversation(id)}
      onAsk={(a) => {
        if (busy || loadFailed || historyLock.current) return;
        const lock = actionLock(plan, a.intent);
        if (lock) { sayUser(a.label); return push(<CardRow>{renderActionLock(a.label, lock)}</CardRow>); }
        send(a.label, a.intent);
      }}
      autoSave={autoSave}
      onSave={() => void saveActive()}
      saveLabel={plan ? "Saved chats are on Career" : "Save chat"}
      canSave={!busy && !activeDeleted && !loadFailed && transcript.length > 0 && plan === "career"}
      retrySave={activeChat?.saveError && !loadFailed && !activeDeleted}
      onChoose={() => setNavOpen(false)}
    />
  );
  const mainEl = (
      <main className="occ4-main">
        {(historyError || activeChat?.conflict) && <p role="alert">{historyError || activeChat?.conflict}</p>}
        <header className="occ4-head">
          <button type="button" className="occ4-navtoggle" aria-label="Conversations" ref={navButtonRef} aria-expanded={navOpen} onClick={() => setNavOpen(true)}>☰</button>
          <div className="occ4-modepick">
            <button
              type="button"
              className="occ4-mode-btn"
              aria-haspopup="menu"
              aria-expanded={modeOpen}
              ref={modeButtonRef}
              disabled={busy || loadFailed}
              onClick={() => setModeOpen((o) => !o)}
            >
              <span className="occ4-mode-dot" aria-hidden />
              <span className="occ4-mode-label">{SPECIALISTS.find((s) => s.id === agent)?.label}</span>
              {agent === DEFAULT_SPECIALIST && <span className="occ4-mode-auto">Auto</span>}
              <svg className="occ4-mode-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                <path d="M6 9l6 6 6-6" />
              </svg>
            </button>
            {modeOpen && (
              <>
                <button type="button" className="occ4-mode-backdrop" aria-label="Close specialist menu" onClick={() => { setModeOpen(false); modeButtonRef.current?.focus(); }} />
                <div className="occ4-mode-menu" role="menu" ref={modeMenuRef} onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setModeOpen(false);
                    modeButtonRef.current?.focus();
                  }
                  if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
                    e.preventDefault();
                    const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button[role="menuitemradio"]'));
                    const index = items.indexOf(document.activeElement as HTMLButtonElement);
                    const next = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (index + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
                    items[next]?.focus();
                  }
                }}>
                  {SPECIALISTS.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={a.id === agent}
                      className={`occ4-mode-item${a.id === agent ? " on" : ""}`}
                      onClick={() => {
                        setAgent(a.id);
                        setModeOpen(false);
                        modeButtonRef.current?.focus();
                        if (a.id !== "interview") setFeedbackRetry(null);
                        // A specialist runs when picked (Review stays Auto).
                        if (a.id === "simulate") void runSimulate();
                        else if (a.id === "interview") void askQuestion(0);
                        else if (a.id === "cover") void runCover();
                      }}
                    >
                      <span className="occ4-mode-item-top">
                        <b>{a.label}</b>
                        {a.id === DEFAULT_SPECIALIST && <span className="occ4-mode-auto">Auto</span>}
                      </span>
                      <span className="occ4-mode-desc">{a.desc}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
          <span className="occ4-preview-note">occ4 · preview</span>
          <span className="occ4-ctx">
            {cvReady ? "CV ✓" : "CV —"} · {roleReady ? "JD ✓" : "JD —"}
          </span>
          <button
            type="button"
            className={`occ4-pv-toggle${previewOpen ? " on" : ""}`}
            aria-pressed={previewOpen}
            onClick={() => setPreviewOpen((o) => !o)}
          >
            ▦ CV
          </button>
        </header>

        <div className="occ4-thread" ref={threadRef} aria-busy={busy}>
          <ChatMessage role="bot">
            Add your CV and the job description, then pick a specialist or ask me to review, simulate the
            gap, preview a template or draft a cover letter. Everything stays grounded in what&rsquo;s
            actually in your documents.
          </ChatMessage>
          {messages.map((m) => (
            <div key={m.id}>{m.node}</div>
          ))}
          {running && (
            <ChatMessage role="bot">
              <span className="occ4-working" role="status" aria-live="polite">
                Working<span className="occ4-dots" aria-hidden><i /><i /><i /></span>
              </span>
            </ChatMessage>
          )}
        </div>

        <div className="occ4-composer">
          {contextOpen && (
            <div className="occ4-context">
              <div className="occ4-field">
                <div className="occ4-field-head">
                  <span>Your CV</span>
                  <label className={`occ4-upload${uploading || running ? " disabled" : ""}`}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                      <path d="M12 16V4M7 9l5-5 5 5M4 20h16" />
                    </svg>
                    {uploading === "cv" ? "Reading…" : "Upload PDF / DOCX / TXT"}
                    <input
                      type="file"
                      accept=".pdf,.docx,.txt"
                      disabled={busy || loadFailed}
                      onChange={(e) => void uploadDocument("cv", e)}
                    />
                  </label>
                </div>
                <textarea
                  disabled={busy || loadFailed}
                  value={cv}
                  onChange={(e) => { setCv(e.target.value); setCvDocId(null); }}
                  onBlur={structurePastedCv}
                  placeholder="…or paste your CV text"
                  rows={4}
                />
                {cvFileName && <p className="occ4-file">✓ {cvFileName}</p>}
              </div>
              <div className="occ4-field">
                <div className="occ4-field-head">
                  <span>Job description</span>
                  <label className={`occ4-upload${uploading || running ? " disabled" : ""}`}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                      <path d="M12 16V4M7 9l5-5 5 5M4 20h16" />
                    </svg>
                    {uploading === "jobDescription" ? "Reading…" : "Upload PDF / DOCX / TXT"}
                    <input
                      type="file"
                      accept=".pdf,.docx,.txt"
                      disabled={busy || loadFailed}
                      onChange={(e) => void uploadDocument("jobDescription", e)}
                    />
                  </label>
                </div>
                <textarea
                  disabled={busy || loadFailed}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="…or paste the role's job description"
                  rows={4}
                />
                {roleFileName && <p className="occ4-file">✓ {roleFileName}</p>}
              </div>
              {uploadError && (
                <p className="occ4-upload-error" role="alert">
                  {uploadError}
                </p>
              )}
              <div className="occ4-context-actions">
                <Button
                  variant="gold"
                  size="sm"
                  disabled={!cvReady || !roleReady || busy || loadFailed}
                  onClick={() => {
                    setContextOpen(false);
                    send("Review my CV against the JD", "review");
                  }}
                >
                  Review my CV
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!cvReady || !roleReady || busy || loadFailed}
                  onClick={() => {
                    setContextOpen(false);
                    send("Keyword coverage", "match");
                  }}
                >
                  Keyword coverage
                </Button>
                {(!cvReady || !roleReady) && (
                  <span className="occ4-context-hint">Add both your CV and the JD to continue.</span>
                )}
              </div>
              <p className="occ4-context-note">
                Upload a PDF, DOCX or TXT, or paste text. Used only to run your request — nothing is
                sent anywhere until you ask for a review or comparison.
              </p>
            </div>
          )}
          <div className="occ4-chips">
            <button type="button" className="occ4-chip" onClick={() => setContextOpen((o) => !o)}>
              {contextOpen ? "Hide CV & JD" : cvReady && roleReady ? "CV & JD ✓" : "Add CV & JD"}
            </button>
            {CHIPS.map((c) => (
              <button key={c.intent} type="button" className="occ4-chip" title={c.hint} disabled={busy || loadFailed} onClick={() => send(c.label, c.intent)}>
                {c.label}
              </button>
            ))}
          </div>
          {agent === "interview" && feedbackRetry && (
            <div role="alert" className="occ4-rec-apply">
              <span>Your answer is preserved. Retry feedback without submitting another answer.</span>
              <Button variant="primary" size="sm" disabled={busy || loadFailed} onClick={() => void submitAnswer(feedbackRetry.answer, feedbackRetry)}>Retry feedback</Button>
            </div>
          )}
          <div className="occ4-box">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  send(input);
                  setInput("");
                }
              }}
              placeholder={
                running
                  ? "Working…"
                  : agent === "interview" && intPhase === "question"
                    ? "Type your answer…"
                    : "Ask Orire to do something…"
              }
              aria-label="Message the Career Copilot"
              disabled={busy || loadFailed}
            />
            <button
              type="button"
              className="occ4-send"
              aria-label="Send"
              disabled={busy || loadFailed}
              onClick={() => {
                send(input);
                setInput("");
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                <path d="M22 2L11 13M22 2l-7 20-4-9-9-4z" />
              </svg>
            </button>
          </div>
        </div>
      </main>
  );
  const paperEl = draft && DraftTemplate ? (
<div id="cv-paper" aria-hidden className="occ4-export-paper">
          <DraftTemplate cv={draft} />
        </div>
  ) : null;
  const previewEl = previewOpen ? (
<aside className="occ4-preview" aria-label="Working CV preview">
          <div className="occ4-pv-head">
            <span className="occ4-pv-ctx">
              {cvReady ? "CV ✓" : "CV —"} · {roleReady ? "JD ✓" : "JD —"}
            </span>
            {coverage !== null && <MatchRing value={coverage} tone="gold" size={64} label="coverage" />}
            {draft && (
              <button type="button" className={`occ4-pv-edit${editMode ? " on" : ""}`} aria-pressed={editMode} onClick={toggleEdit}>
                {editMode ? "Done" : "Edit"}
              </button>
            )}
            {draft && (
              <button type="button" className="occ4-pv-studio" onClick={() => openInStudio("edit")} title="Open this draft in the full Studio editor">
                Studio →
              </button>
            )}
            <button type="button" className="occ4-pv-close" aria-label="Close preview" onClick={() => setPreviewOpen(false)}>
              ✕
            </button>
          </div>
          <div className="occ4-pv-scroll">
            {!draft ? (
              <p className="occ4-pv-empty">Bring a CV (PDF or DOCX) to see your working draft here.</p>
            ) : editMode ? (
              <Occ4Editor key={editOpenSeq} cv={draft} onEdit={handleInlineEdit} />
            ) : DraftTemplate ? (
              <div className="occ4-pv-page paper"><DraftTemplate cv={draft} /></div>
            ) : null}
          </div>
        </aside>
  ) : null;

  return (
    <V4CopilotFrame panel={panel} drawerOpen={navOpen} onCloseDrawer={() => { setNavOpen(false); navButtonRef.current?.focus(); }}>
      <div className={`occ4-v4body${previewOpen ? " with-preview" : ""}`}>
        {activeDeleted ? <main className="occ4-main"><p role="alert">This conversation was deleted in another session.</p></main> : <>{mainEl}{paperEl}{previewEl}</>}
      </div>
    </V4CopilotFrame>
  );
}


/** Bot avatar + a result card, aligned left (no bubble around the card). */
function CardRow({ children }: { children: ReactNode }) {
  return (
    <div className="or-msg or-msg--bot">
      <div className="or-msg__av" aria-hidden>
        ✦
      </div>
      <div style={{ maxWidth: 460, width: "100%" }}>{children}</div>
    </div>
  );
}

function renderMatch(result: MatchResult): ReactNode {
  return (
    <CopilotCard title="Keyword coverage" icon={<Spark />} tag={`${result.coverage}%`}>
      <div className="occ4-cov">
        <MatchRing value={result.coverage} tone="gold" size={96} label="coverage" />
        <p className="occ4-advice-summary" style={{ margin: 0 }}>
          {result.matched} of {result.checked} role term{result.checked === 1 ? "" : "s"} appear in your
          CV. This is keyword coverage, not a hiring score.
        </p>
      </div>
      <div className="occ4-terms">
        <div>
          <b>Found in your CV</b>
          <div className="occ4-chiprow">
            {result.matchedTerms.length ? (
              result.matchedTerms.map((t) => (
                <span key={t} className="occ4-term occ4-term--ok">
                  {t}
                </span>
              ))
            ) : (
              <span className="occ4-term-empty">None matched yet.</span>
            )}
          </div>
        </div>
        <div>
          <b>Not found in your CV</b>
          <div className="occ4-chiprow">
            {result.unverifiedTerms.length ? (
              result.unverifiedTerms.map((t) => (
                <span key={t} className="occ4-term occ4-term--miss">
                  {t}
                </span>
              ))
            ) : (
              <span className="occ4-term-empty">Nothing missing.</span>
            )}
          </div>
        </div>
      </div>
      <p className="occ4-disclaimer">{result.disclaimer}</p>
    </CopilotCard>
  );
}

// Handoff card shown when a *different* CV is already open in Studio: confirm
// before converging on the working draft so Studio is never silently overwritten.
function renderStudioHandoff(view: "target" | "edit", onConfirm: () => void): ReactNode {
  const where = view === "target" ? "the full simulation" : "the editor";
  return (
    <CopilotCard
      title="Open in Studio?"
      icon={<Spark />}
      footer={<Button variant="primary" size="sm" onClick={onConfirm}>Replace & open {where}</Button>}
    >
      <p className="occ4-advice-summary" style={{ margin: 0 }}>
        A different CV is already open in Studio. Opening {where} will replace it with this conversation&rsquo;s
        working draft. Your saved versions in the library aren&rsquo;t affected.
      </p>
    </CopilotCard>
  );
}

function renderSimulate(result: MatchResult, onStudio?: () => void): ReactNode {
  const gaps = result.unverifiedTerms;
  return (
    <CopilotCard
      title="Simulate the gap"
      icon={<Spark />}
      tag={`${result.coverage}% covered`}
      footer={onStudio && <Button variant="ghost" size="sm" onClick={onStudio}>See the full simulation in Studio →</Button>}
    >
      <div className="occ4-cov">
        <MatchRing value={result.coverage} tone="gold" size={96} label="coverage" />
        <p className="occ4-advice-summary" style={{ margin: 0 }}>
          Against this role, your CV covers {result.matched} of {result.checked} key term
          {result.checked === 1 ? "" : "s"}.{" "}
          {gaps.length
            ? `Closing the ${gaps.length} gap${gaps.length === 1 ? "" : "s"} below would raise that.`
            : "No obvious keyword gaps."}
        </p>
      </div>
      {gaps.length > 0 && (
        <div className="occ4-terms">
          <div>
            <b>Gaps to close</b>
            <div className="occ4-chiprow">
              {gaps.map((t) => <span key={t} className="occ4-term occ4-term--miss">{t}</span>)}
            </div>
          </div>
        </div>
      )}
      <p className="occ4-disclaimer">
        A deterministic keyword model of the role, not an AI hiring prediction. A missing term is a prompt
        to add evidence, not proof you lack the skill.
      </p>
    </CopilotCard>
  );
}

function renderDraftCard(cv: CVData, source: string): ReactNode {
  const roles = cv.experience.filter((e) => e.company.trim() || e.role.trim()).length;
  const bullets = cv.experience.reduce((n, e) => n + e.highlights.filter((h) => h.trim()).length, 0);
  const skills = cv.skills.reduce((n, g) => n + g.items.filter((s) => s.trim()).length, 0);
  const name = cv.basics.fullName.trim() || "your CV";
  const title = cv.basics.title.trim();
  return (
    <CopilotCard title="Imported your CV" icon={<Spark />} tag="draft ready">
      <p className="occ4-advice-summary">
        I read <b>{source}</b> into an editable working draft — {name}
        {title ? `, ${title}` : ""}. {roles} role{roles === 1 ? "" : "s"}, {bullets} bullet
        {bullets === 1 ? "" : "s"}, {skills} skill{skills === 1 ? "" : "s"}. Add a job description and I&rsquo;ll
        tailor everything to it.
      </p>
      <p className="occ4-disclaimer">
        Structured with the same importer the editor uses — nothing invented. This is your working draft:
        every tool reads and writes it.
      </p>
    </CopilotCard>
  );
}

function renderCover(letter: CoverLetter): ReactNode {
  const full = [letter.opening, ...letter.body, letter.closing, letter.signoff].filter(Boolean).join("\n\n");
  return (
    <CopilotCard title="Cover letter" icon={<Spark />} tag="grounded draft">
      <div className="occ4-cover">
        {letter.opening && <p>{letter.opening}</p>}
        {letter.body.map((p, i) => <p key={i}>{p}</p>)}
        {letter.closing && <p>{letter.closing}</p>}
        {letter.signoff && <p>{letter.signoff}</p>}
      </div>
      <div className="occ4-rec-apply">
        <Button variant="ghost" size="sm" onClick={() => { void navigator.clipboard?.writeText(full); }}>Copy letter</Button>
      </div>
      <p className="occ4-disclaimer">
        Grounded in your working draft — it only restates facts already in your CV. Check names and dates
        before sending.
      </p>
    </CopilotCard>
  );
}

/** The line shown when a saved chat is reopened, by what could be brought back. */
function restoredNote(cv: boolean, job: boolean, cvDeleted: boolean, title?: string): string {
  if (cv && job) return `Here's your saved conversation. I've brought back “${title}” and the job description, so you can carry on.`;
  if (cv) return `Here's your saved conversation, with “${title}” as your working CV. Add the job description to continue.`;
  if (job) return "Here's your saved conversation, with its job description. Add your CV to continue working.";
  return cvDeleted
    ? "Here's your saved conversation. The CV version it used has been deleted from your library, so add your CV again to continue."
    : "Here's your saved conversation. Add your CV and the job description to continue working.";
}

function renderActionLock(label: string, needs: ActionLock): ReactNode {
  const plan = needs === "career" ? "Career" : "Pro";
  return (
    <CopilotCard title={`${label} is on ${plan}`} icon={<Spark />} tag={needs}>
      <p className="occ4-advice-summary">
        This works the same as in the CV Studio, where it comes with the {plan} plan. Refine and chatting with the Copilot are open on your plan.
      </p>
      <div className="occ4-rec-apply">
        <Link className="occ4-pv-toggle" href={V4_PLAN_HREF}>Upgrade to {plan}</Link>
        <Link className="occ4-pv-toggle" href={V4_PLAN_HREF}>Compare plans</Link>
      </div>
    </CopilotCard>
  );
}

function renderNoReplies(cap: number | null, monthly: boolean): ReactNode {
  return (
    <CopilotCard title="You&apos;ve used your Copilot replies" icon={<Spark />} tag="limit">
      <p className="occ4-advice-summary">
        {`Your plan includes ${cap ?? "a set number of"} replies${monthly ? " a month, and they come back next month" : ""}. The quick actions still work within your Studio limits.`}
      </p>
      <div className="occ4-rec-apply"><Link className="occ4-pv-toggle" href={V4_PLAN_HREF}>Compare plans</Link></div>
    </CopilotCard>
  );
}

function renderSimulateHandoff(): ReactNode {
  return (
    <CopilotCard title="Simulate runs in the CV Studio" icon={<Spark />}>
      <p className="occ4-advice-summary">Simulate compares your CV with an ideal candidate for the role, and uses your plan&apos;s simulations. Open it in the Studio to run it.</p>
      <div className="occ4-rec-apply"><Link className="occ4-pv-toggle" href={V4_SIMULATE_HREF}>Open Simulate</Link></div>
    </CopilotCard>
  );
}

function renderChatSuggestion(intent: ChatIntent, run: (intent: ChatIntent) => void): ReactNode {
  return (
    <div className="occ4-chiprow">
      <button type="button" className="occ4-chip" onClick={() => run(intent)}>{CHAT_ACTION_LABEL[intent]}</button>
    </div>
  );
}

function renderSaved(title: string): ReactNode {
  return (
    <CopilotCard title="Saved to your library" icon={<Spark />} tag="done">
      <p className="occ4-advice-summary">
        Saved <b>{title}</b> as a new private version. Your active CV is untouched — open Orire to find it in
        your library and export to PDF or DOCX.
      </p>
      <div className="occ4-rec-apply"><Link className="occ4-pv-toggle" href="/">Open Orire</Link></div>
    </CopilotCard>
  );
}

function classify(text: string): Intent {
  const t = text.toLowerCase();
  if (/review|tailor|improve|rewrite|better|advi[cs]e|recommend/.test(t)) return "review";
  if (/\brefine\b|full[- ]?cv|whole cv|tailor everything|rewrite the whole/.test(t)) return "refine";
  if (/simulate|gap|ideal candidate|how do i stack/.test(t)) return "simulate";
  if (/match|keyword|compare|overlap|coverage/.test(t)) return "match";
  if (/template|layout|design|theme|style|look/.test(t)) return "template";
  if (/cover|letter/.test(t)) return "cover";
  if (/application|applied|track|pipeline|kanban/.test(t)) return "applications";
  if (/export|download|pdf|docx|word file|copy as text/.test(t)) return "export";
  if (/my library|saved cv|open a cv|load a cv|my cvs|my versions|browse/.test(t)) return "library";
  if (/\bsave\b|keep this|store it|new version/.test(t)) return "save";
  if (/interview|practi[cs]e|question/.test(t)) return "interview";
  return "default";
}
