"use client";

import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCVStore } from "@/lib/store/cvStore";
import { useTargetStore } from "@/lib/store/targetStore";
import { WorkspaceJobControls } from "@/components/v4/WorkspaceJobControls";
import { fetchWorkspaceJob } from "@/lib/v4/workspaceJobClient";
import { isWorkspaceJobRef, sameWorkspaceJobRef, type WorkspaceJob, type WorkspaceJobRef } from "@/modules/applications/contracts";
import { restoreResume } from "@/lib/v4/copilotResume";
import { detectPaste, LONG_PASTE } from "@/lib/v4/copilotPaste";
import { looksLikeCV, looksLikeJobDescription } from "@/lib/occ/document-validation";
import { MAX_INTERVIEW_TURNS, type InterviewQuestion, type InterviewFeedback } from "@/lib/occ/interview";
import { runCvReview } from "@/lib/v4/reviewRun";
import { requestIdealCandidate } from "@/lib/ai/simulationRun";
import { requestRetone } from "@/lib/ai/retoneRun";
import { analyzeTone, type ToneLabel } from "@/lib/ai/retone";
import { flaggedNumbers } from "@/lib/ai/claimCheck";
import { diffCv } from "@/lib/ai/cvDiff";
import { printGapReport } from "@/lib/ai/simulateReport";
import { targetMatch } from "@/lib/ai/simulate";
import { rankMissingSkills, rankMissingSections } from "@/lib/ai/simulateImpact";
import { SECTION_LABELS } from "@/lib/cv/schema";
import type { CVData } from "@/lib/cv/schema";
import type { ParsedCV } from "@/lib/ingest/parse";
import { cvDataFromParsed } from "@/lib/cv/fromParsed";
import { cvDataToText } from "@/lib/cv/cvDataToText";
import { parseCVText } from "@/lib/ingest/parse";
import { explicitCvEdit, previewScopedEdit } from "@/lib/v4/scopedRefine";
import { continuedTask, intentIndex, planIntent, taskContext, type IntentTask } from "@/lib/v4/intentPlan";
import type { IntentResult } from "@/lib/occ/chat";
import { resolveEvidenceEdit, type EvidencePlan } from "@/lib/v4/evidenceScopedEdit";
import { followUpGuidance, isGoAhead, offeredSubject, offerToContinue, promisesEdits, recommendedSubject, remaining, requestedRewrite, requestsWholeCv, resolveFollowUp, subjectParts, type NextStep, type Subject } from "@/lib/v4/followUp";
import { copilotState, historyTurn } from "@/lib/v4/copilotState";
import { planSectionRewrite, sectionMode, type SectionPick, type SectionPlan } from "@/lib/v4/sectionRewrite";
import { startGuidedEdit, guidedReply, resolveGuidedChoice, planMultiEdit, type GuidedChoice, type GuidedEdit, type MultiEditPlan } from "@/lib/v4/guidedCvEdit";
import type { CvEdit } from "@/lib/v4/structuredCvEdit";
import { Occ4GuidedEdit } from "./Occ4GuidedEdit";
import { editRequest, sections, selectedDraft, selectedCvEdit, versionChanges, type Proposals, type Selection } from "@/lib/v4/copilotEdits";
import { Occ4Record } from "./Occ4Record";
import { chatRecord, type ChatRecord } from "@/lib/occ/chatRecord";
import { adviceChanges, recordChanges } from "@/lib/v4/chatRecordChanges";
import { ComparisonBody, DraftSaved, LiveDraft, VersionDiff, type SavedDoc } from "./Occ4Versions";
import { exportCVtoPDF } from "@/lib/export/pdf";
import { exportCVtoDocx } from "@/lib/export/docx";
import { cvToPlainText } from "@/lib/export/plaintext";
import { coerceCoverLetter } from "@/lib/ai/coverLetter";
import type { CoverLetter } from "@/lib/cv/coverLetter";
import { getStorageScopeState } from "@/lib/store/applyStorageScope";
import { useSyncStore } from "@/lib/store/syncStore";
import { useLibraryStore } from "@/lib/store/libraryStore";
import { sameCvContent, sameResourceRef, type CvResource, type RevisionPreview, type RestoreDirection } from "@/lib/v4/cvResource";
import { activateResource, adoptStudioResource, settleStudioResource, commitStudioEdit, createResource, currentScope, fetchCvResource, fetchRevisionPreview, restoreResource, studioMatches, studioUnchanged, updateResource, type StudioSnapshot } from "@/lib/v4/cvResourceClient";
import { revisionCommand, revisionScopeMatches, type RevisionCommand } from "@/lib/v4/revisionCommand";
import { type CvField, writeCvField } from "@/lib/occ/versionPatch";
import { SAVED_TURN_MAX, type SavedOccTurn } from "@/lib/occ/conversationSave";
import { publishConversationDeleted, subscribeConversationDeleted } from "@/lib/occ/conversationDeletion";
import { Button } from "@/components/ui/Button";
import { ChatMessage } from "@/components/ui/ChatMessage";
import { CopilotCard } from "@/components/ui/CopilotCard";
import { Diff } from "@/components/ui/Diff";
import { MatchRing } from "@/components/ui/MatchRing";
import { getTemplate } from "@/components/templates/registry";
import { ReadOnlyCvPreview } from "@/components/templates/PreviewEditing";
import { Occ4Review } from "./Occ4Review";
import { Occ4Templates } from "./Occ4Templates";
import { Occ4Library } from "./Occ4Library";
import { Occ4CvPicker } from "./Occ4CvPicker";
import { Occ4Clarify, type ClarifyChoice } from "./Occ4Clarify";
import { Occ4Refine } from "./Occ4Refine";
import { Occ4Export } from "./Occ4Export";
import { Occ4Editor } from "./Occ4Editor";
import { Occ4Applications } from "./Occ4Applications";
import { runRefine as refineCv, runSectionRewrite, prepareGroupedCvEdits } from "@/lib/v4/refineRun";
import { fetchFeedback, fetchQuestion } from "@/lib/v4/interviewApi";
import { V4CopilotFrame } from "@/components/v4/V4CopilotFrame";
import { V4CopilotPanel } from "@/components/v4/V4CopilotPanel";
import { useUsageStore } from "@/lib/store/usageStore";
import { fetchForActor } from "@/shared/requestActor";
import { classify, guidanceFor, jobReadContext, missingDocument, quotedReplacement, requestWithBullets, shouldChooseCv, studioRequest, type AttachmentKind, type Intent, type LastResult } from "@/lib/v4/copilotTask";
import { INSTRUCTION_MAX, RESULT_MAX, type TaskGuidance } from "@/lib/ai/taskGuidance";
import { answerReady, ANSWER_MIN, ANSWER_MAX, isInterviewContinuation, type InterviewContext } from "@/lib/v4/interview";
import { ComposerMenu } from "./ComposerMenu";
import { COPILOT_AGENTS, type CopilotAgent, CHAT_ACTION_LABEL, asksToTailor, namedAction, actionLock, chatAccess, type ActionLock } from "@/lib/v4/copilot";
import { CHAT_WINDOW_HEADER, type SavedMessage } from "@/lib/v4/copilotHistory";
import { chatRetryDelay, encodeChatSave } from "@/lib/v4/copilotSave";
import { CANCELLED, CHAT_HISTORY_TURNS, CHAT_MESSAGE_MAX, type ChatIntent, type ChatReply } from "@/lib/occ/chat";
import "./occ4.css";
import { studioTabFor, V4_COMPARE_HREF, V4_COVER_LETTER_HREF, V4_INTERVIEW_HREF, V4_LIBRARY_HREF, V4_PLAN_HREF, V4_REFINE_HREF, V4_SIMULATE_HREF, V4_STUDIO_HREF } from "@/lib/v4/nav";
import { lockTarget } from "@/lib/ai/lockTarget";
import { useStudioResults, type InterviewSession } from "@/lib/store/studioResultStore";
import { studioContext } from "@/lib/v4/studioContext";
import { screenLabel } from "@/lib/v4/returnPath";
import { changedText } from "@/lib/v4/changedText";
import { chatTitle } from "@/lib/v4/chatTitle";
import { clockTime, dayLabel, fullTime, messageTime, sameDay } from "@/lib/v4/chatTime";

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


type Msg = { id: number; node: ReactNode; at: number; from: "you" | "OCC" };
const interpret = process.env.NEXT_PUBLIC_ORIRE_INTENT_INTERPRETER === "true";
type PendingTask = { intent: Intent; text: string; dispatch?: boolean; chooseCv?: boolean; replaceCv?: boolean; interpreted?: IntentTask; section?: boolean };
type Comparison = { title: string; status: string; diff?: { before: CVData; after: CVData; edit?: CvEdit } };
type Offer = { tool: Exclude<Intent, "default"> | "compare"; text: string; subject?: Subject; /** Part of a recommendation, so Copilot goes on to the rest afterwards. */ guided?: true } | { plan: MultiEditPlan };
/** What a tapped answer does. Only "say" goes back to the model, as the user's own message. */
type Choice = ClarifyChoice & (
  | { do: "say" }
  | { do: "rewrite"; subject: Subject; text: string }
  | { do: "section"; pick: SectionPick; text: string }
  | { do: "role"; context: IntentTask; op: number; role: string }
);
type Clarify = { choices: Choice[]; question: string; before: CVData | null; text: string };
type JobSource = Pick<ReturnType<typeof useTargetStore.getState>, "jd" | "workspaceJobRef" | "jobApplicationId">;
function sameJob(a: JobSource, b: JobSource) {
  return a.jd === b.jd && a.jobApplicationId === b.jobApplicationId && sameWorkspaceJobRef(a.workspaceJobRef, b.workspaceJobRef);
}
type MatchResult = { coverage: number; matched: number; matchedTerms: string[]; unverifiedTerms: string[]; checked: number; disclaimer: string };

const DEFAULT_SPECIALIST: CopilotAgent = "auto";
const TOOLS = [
  { id: "cv", label: "Upload CV", icon: "M12 16V4M7 9l5-5 5 5M4 16v4h16v-4" },
  { id: "studioCv", label: "Use saved Studio CV", icon: "M5 4h14v16H5zM8 8h8M8 12h8" },
  { id: "library", label: "Choose from library", icon: "M3 6h7l2 2h9v12H3z" },
  { id: "job", label: "Add job description", icon: "M3 7h18v13H3zM9 7V4h6v3M3 12h18M12 10v4" },
  { id: "template", label: "Templates", icon: "M4 4h16v16H4zM4 10h16M10 10v10" },
  { id: "save", label: "Save to library", icon: "M5 3h14v18l-7-5-7 5z" },
  { id: "export", label: "Export CV", icon: "M12 4v12M7 11l5 5 5-5M4 16v4h16v-4" },
  { id: "applications", label: "Applications", icon: "M4 5h16v14H4zM9 5v14M15 5v14" },
] as const;

const Spark = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="var(--or-violet)" strokeWidth="2" aria-hidden>
    <path d="M12 2l2.4 7.4H22l-6 4.5 2.3 7.1L12 16.5 5.7 21l2.3-7.1-6-4.5h7.6z" />
  </svg>
);

// A conversation is scoped to one CV + JD. occ4 keeps several in memory and
// swaps the full working state when you switch — so you can tailor for a few
// jobs in parallel. Only the transcript, saved references and safe composer
// settings survive a reload. Pending actions never run on restore.
type ConvMeta = { id: string; title: string; /** The request an automatic title is made from. */ request?: string; at?: number; backendId?: string; readOnly?: boolean; saveError?: boolean; conflict?: string };
type ChatWriter = {
  backendId?: string;
  writing: boolean;
  blocked?: boolean;
  next?: () => Promise<void>;
  pending?: { key: string; body: string; sig: string; end: number };
  failures?: number;
  retry?: () => Promise<void>;
  retryTimer?: ReturnType<typeof setTimeout>;
};
function cancelWriterRetry(writer: ChatWriter) {
  clearTimeout(writer.retryTimer);
  writer.retryTimer = undefined;
  writer.retry = undefined;
}
function discardWriter(writers: Map<string, ChatWriter>, id: string) {
  const writer = writers.get(id);
  if (writer) cancelWriterRetry(writer);
  writers.delete(id);
}
type InterviewAttempt = { context: InterviewContext; index: number; question: string; answer: string };
type Checkpoint = { draft: CVData; cv: string; docId: string | null; resource: CvResource | null; templateId: string };
type DocumentEditor = {
  source?: JobSource; studioPath?: string;
  temporary?: boolean; instruction?: string; kind: AttachmentKind;
  text: string; name: string; parsed?: ParsedCV | null;
  jobRef?: WorkspaceJobRef | null; applicationId?: string | null;
};
type ConvSnapshot = {
  studioId?: string | null; linkedJob: boolean;
  input: string; editor: DocumentEditor | null; uploadError: string;
  original: CVData | null; past: Checkpoint[]; future: Checkpoint[]; proposals: Proposals | null;
  messages: Msg[]; agent: CopilotAgent; cv: string; draft: CVData | null; description: string;
  cvFileName: string; roleFileName: string; coverage: number | null; templateId: string;
  intPhase: "idle" | "question" | "feedback"; intIndex: number; intQuestion: InterviewQuestion | null;
  lastStructured: string; transcript: SavedOccTurn[]; cvDocId: string | null; resource: CvResource | null;
  feedbackRetry: InterviewAttempt | null;
  revision: symbol; grounding: symbol;
  temporaryJob: boolean; missingDraft: boolean; jobRef: WorkspaceJobRef | null; jobApplicationId: string | null;
  sequenceOffset: number; earlier: SavedMessage[]; historyBefore: number | null;
  historyStart: number; pending: PendingTask | null; guided: GuidedEdit | null; multiPlan: MultiEditPlan | null; lastResult?: LastResult; interviewGuidance?: TaskGuidance;
};

/** The one conversation instance, retained by the authenticated V4 layout. */
export function Occ4Workspace({ actorId, compact, visible, modal, onOpenStudio, onShowResult }: {
  actorId: string; compact: boolean; visible: boolean; modal: boolean;
  onOpenStudio: (href: string) => void; onShowResult: (href: string) => void;
}) {
  const actorFetch = useCallback((input: string, init?: RequestInit) => fetchForActor(actorId, input, init), [actorId]);
  const [agent, setAgent] = useState<CopilotAgent>(DEFAULT_SPECIALIST);
  const agentLabel = COPILOT_AGENTS.find(a => a.id === agent)?.label;
  const [input, setInput] = useState("");
  const [cv, setCv] = useState("");
  // The working draft — the structured spine every tool reads and writes. When
  // present, review/match run on it (serialized) rather than the raw paste.
  const [draft, setDraft] = useState<CVData | null>(null);
  const [original, setOriginal] = useState<CVData | null>(null);
  const [past, setPast] = useState<Checkpoint[]>([]);
  const [future, setFuture] = useState<Checkpoint[]>([]);
  const [proposals, setProposals] = useState<Proposals | null>(null);
  const [task, setTask] = useState<IntentTask | null>(null);
  const [offer, setOffer] = useState<Offer | null>(null);
  const [clarify, setClarify] = useState<Clarify | null>(null);
  const pathname = usePathname();
  // Cards and running requests outlive the render that made them, so they read the current screen here.
  const surface = useRef({ pathname, visible, modal });
  useEffect(() => { surface.current = { pathname, visible, modal }; }, [pathname, visible, modal]);
  const screen = pathname.startsWith(V4_STUDIO_HREF) ? studioTabFor(pathname) : null;
  const studioCv = useCVStore(s => s.cv);
  const studioTemplate = useCVStore(s => s.activeTemplate);
  const studioBinding = useCVStore(s => s.cloudBinding);
  const studioSaving = useSyncStore(s => s.status === "saving");
  const savedCvs = useLibraryStore(s => s.versions.length);
  const studioReady = useCVStore(s => s.started && s.cloudBinding !== undefined);
  const studioJob = useTargetStore(s => s.jd);
  const studioJobRef = useTargetStore(s => s.workspaceJobRef);
  const studioApplication = useTargetStore(s => s.jobApplicationId);
  // The saved name tells apart several CVs that all carry the same person's name.
  const studioTitle = useLibraryStore(s => s.versions.find(v => v.id === studioBinding?.id)?.name) || studioCv.basics.fullName || "Studio CV";
  const [studioId, setStudioId] = useState<string | null | undefined>();
  const linkedCv = studioReady && studioId !== undefined && studioId === (studioBinding?.id ?? null);
  const [linkedJob, setLinkedJob] = useState(false);
  const [confirmation, setConfirmation] = useState<{ before: CVData; after: CVData; studio?: boolean; template?: string; edit?: CvEdit; restore?: { preview: RevisionPreview; active: boolean }; skipped?: string[]; next?: NextStep } | null>(null);
  // Only edits belonging to the very same review can be approved in sequence.
  const reviewSources = useRef(new WeakMap<CVData, Proposals>());
  const [description, setDescription] = useState("");
  const [jobRef, setJobRef] = useState<WorkspaceJobRef | null>(null);
  const [jobApplicationId, setJobApplicationId] = useState<string | null>(null);
  const [editor, setEditor] = useState<DocumentEditor | null>(null);
  const [running, setRunningState] = useState(false);
  // State disables controls on the next render. Lock immediately as well so
  // repeated submit events in the same frame cannot spend a second credit.
  const requestLock = useRef(false);
  function setRunning(value: boolean) {
    requestLock.current = value;
    setRunningState(value);
  }
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const documentField = useRef<HTMLTextAreaElement>(null);
  const navButtonRef = useRef<HTMLButtonElement>(null);
  const [uploading, setUploading] = useState<null | "cv" | "jobDescription">(null);
  const [uploadError, setUploadError] = useState("");
  const [cvFileName, setCvFileName] = useState("");
  // The saved library version the working CV came from (or was saved as), so a saved chat can bring it back.
  const [cvDocId, setCvDocId] = useState<string | null>(null);
  const [resource, setResource] = useState<CvResource | null>(null);
  const [resourceNotice, setResourceNotice] = useState("");
  const [roleFileName, setRoleFileName] = useState("");
  const [intPhase, setIntPhase] = useState<"idle" | "question" | "feedback">("idle");
  const answering = agent === "interview" && intPhase !== "idle";
  const [intIndex, setIntIndex] = useState(0);
  const [intQuestion, setIntQuestion] = useState<InterviewQuestion | null>(null);
  const [feedbackRetry, setFeedbackRetry] = useState<InterviewAttempt | null>(null);
  const interviewLock = useRef(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const closeNav = useCallback(() => {
    setNavOpen(false);
    requestAnimationFrame(() => {
      const button = navButtonRef.current;
      if (button?.getClientRects().length) button.focus({ preventScroll: true });
      else inputRef.current?.focus({ preventScroll: true });
    });
  }, []);
  const drawerOpen = navOpen && compact && visible;
  useEffect(() => {
    if (!navOpen || (compact && visible)) return;
    const frame = requestAnimationFrame(() => { if (visible) closeNav(); else setNavOpen(false); });
    return () => cancelAnimationFrame(frame);
  }, [navOpen, compact, visible, closeNav]);
  const [editMode, setEditMode] = useState(false);
  const [editOpenSeq, setEditOpenSeq] = useState(0);
  const [coverage, setCoverage] = useState<number | null>(null);
  const [templateId, setTemplateId] = useState("aurora");
  const sourceRef = useRef({ cv, docId: cvDocId, resource, templateId });
  useEffect(() => { sourceRef.current = { cv, docId: cvDocId, resource, templateId }; }, [cv, cvDocId, resource, templateId]);
  // A library CV that is not the one open in Studio.
  const separateCopy = !!resource && studioReady && !!studioBinding && studioBinding.id !== resource.id;
  const resourceDirty = !!draft && !!resource && !sameCvContent({ data: draft, template: templateId }, resource);
  const [comparison, setComparison] = useState<Comparison & { draft: CVData; confirmation: typeof confirmation; linked: boolean; dirty: boolean } | null>(null);
  // Any edit, save or approval makes a comparison out of date, so it is no longer shown.
  const shownComparison = comparison && comparison.draft === draft && comparison.confirmation === confirmation &&
    comparison.linked === linkedCv && comparison.dirty === resourceDirty ? comparison : null;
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
  const [sequenceOffset, setSequenceOffset] = useState(0);
  const [earlier, setEarlier] = useState<SavedMessage[]>([]);
  const [historyBefore, setHistoryBefore] = useState<number | null>(null);
  const [earlierError, setEarlierError] = useState("");
  const prependScroll = useRef<{ height: number; top: number } | null>(null);
  const totalCount = sequenceOffset + transcript.length;
  const liveTotalCount = useRef(totalCount);
  const activeChat = conversations.find(c => c.id === activeId);
  const writers = useRef(new Map<string, ChatWriter>());
  const [historyBusy, setHistoryBusy] = useState(false);
  const historyLock = useRef(false);
  const [historyError, setHistoryError] = useState("");
  const [historyLoadFailed, setLoadFailed] = useState(false);
  const loadFailed = historyLoadFailed || !!activeChat?.conflict;
  // An action the user asked for that's waiting on missing CV/JD context. Once
  // the required documents are confirmed the resume effect dispatches it.
  // Result cards retain their render-time revision, including when a chat is
  // stashed. Reattaching identical text must never resurrect old approvals.
  const [revision, setRevision] = useState(() => Symbol());
  const liveRevision = useRef(revision);
  // Individual accepted edits keep the attachment revision for sequential
  // review approvals, but invalidate advice and interview cards grounded in
  // previous CV content, even after undo returns to identical text.
  const [grounding, setGrounding] = useState(() => Symbol());
  const liveGrounding = useRef(grounding);
  const liveInterview = useRef({ agent, phase: intPhase, index: intIndex, question: intQuestion });
  const [temporaryJob, setTemporaryJob] = useState(false);
  const liveTemporaryJob = useRef(temporaryJob);
  const [missingDraft, setMissingDraft] = useState(false);
  const [historyStart, setHistoryStart] = useState(0);
  const [pending, setPending] = useState<PendingTask | null>(null);
  const [guided, setGuided] = useState<GuidedEdit | null>(null);
  const [multiPlan, setMultiPlan] = useState<MultiEditPlan | null>(null);
  const [lastResult, setLastResult] = useState<LastResult>();
  /** The last keyword check, with the texts it was for. Once either changes it is out of date. */
  const [lastMatch, setLastMatch] = useState<{ cv: string; description: string; result: MatchResult } | null>(null);
  const [interviewGuidance, setInterviewGuidance] = useState<TaskGuidance>();
  const previous = lastResult?.cv === cv && lastResult.description === description ? lastResult : undefined;
  function remember(intent: ChatIntent, guidance: TaskGuidance | undefined, result: string) {
    const instruction = [guidance?.previousInstruction, guidance?.instruction].filter(Boolean).join(". ").slice(-INSTRUCTION_MAX);
    setLastResult({ intent, instruction, result: result.slice(0, RESULT_MAX), cv, description });
  }
  const snapshots = useRef<Map<string, ConvSnapshot>>(new Map());
  const convSeq = useRef(1);
  // Last acknowledged transcript and context, keyed by server ID.
  const savedSig = useRef<Map<string, string>>(new Map());
  const savedVersions = useRef<Map<string, { updatedAt: string; count: number }>>(new Map());
  const deletedBackendIds = useRef(new Set<string>());
  const [deletedIds, setDeletedIds] = useState<ReadonlySet<string>>(() => new Set());
  function markDeleted(id: string) {
    deletedBackendIds.current.add(id);
    setDeletedIds(new Set(deletedBackendIds.current));
  }
  const draftMissing = missingDraft || (!!draft && !cvDocId);
  const resume = { composerMode: agent, historyStart, draftMissing, temporaryJob };
  const savedJob = !temporaryJob && description.trim().length >= 30 ? description : "";
  const savedJobRef = savedJob ? jobRef : null;
  const saveSig = () => JSON.stringify([totalCount, cvDocId, savedJob, resume, savedJobRef]);

  // Every plan can chat with its own reply allowance. Some actions need a higher plan.
  const plan = useUsageStore((st) => st.summary?.plan);
  const chatUsage = useUsageStore((st) => st.summary?.metrics.chat);
  const refinesLeft = useUsageStore(st => st.summary?.metrics.refine.remaining);
  const access = chatAccess(chatUsage);

  const cvReady = cv.trim().length >= 30;
  const roleReady = description.trim().length >= 30;
  // In-flight work on the active conversation. While busy, navigation between
  // conversations is locked so a resolving run can't write into another thread.
  const busy = running || !!uploading || historyBusy;
  const startDraft = useCallback((source: CVData | null) => {
    setTask(null); setOffer(null); setClarify(null);
    setStudioId(undefined);
    setMissingDraft(false);
    setOriginal(source);
    setResource(null);
    setResourceNotice("");
    setPast([]); setFuture([]);
    setProposals(null);
    setConfirmation(null);
    setGuided(null); setMultiPlan(null);
  }, [setGuided, setMultiPlan, setConfirmation]);
  const resetActiveState = useCallback(() => {
    startDraft(null);
    setLinkedJob(false);
    setTemporaryJob(false); setJobRef(null); setJobApplicationId(null);
    setRevision(Symbol()); setGrounding(Symbol());
    setLoadFailed(false); setInput(""); setLastResult(undefined); setInterviewGuidance(undefined);
    setMessages([]); setAgent(DEFAULT_SPECIALIST); setCv(""); setCvDocId(null); setDraft(null); setDescription("");
    setCvFileName(""); setRoleFileName(""); setCoverage(null); setTemplateId("aurora");
    setIntPhase("idle"); setIntIndex(0); setIntQuestion(null); setFeedbackRetry(null); lastStructuredRef.current = "";
    setEditor(null); setPreviewOpen(false); setEditMode(false); setUploadError(""); setTranscript([]); setSequenceOffset(0); setEarlier([]); setHistoryBefore(null); setEarlierError(""); setHistoryStart(0); setPending(null);
  }, [startDraft, setEditor, setPreviewOpen, setEditMode, setUploadError, setPending]);
  const actionBlocked = useRef(false);
  useEffect(() => { actionBlocked.current = busy || loadFailed || !!editor; }, [busy, loadFailed, editor]);

  useEffect(() => { liveRevision.current = revision; }, [revision]);
  useEffect(() => { liveGrounding.current = grounding; }, [grounding]);
  useEffect(() => { liveTotalCount.current = totalCount; }, [totalCount]);
  useEffect(() => { liveTemporaryJob.current = temporaryJob; }, [temporaryJob]);
  useEffect(() => {
    liveInterview.current = { agent, phase: intPhase, index: intIndex, question: intQuestion };
  }, [agent, intPhase, intIndex, intQuestion]);
  useEffect(() => { liveDraftRef.current = draft; }, [draft]);
  // Keep the preview's coverage ring in step with the working draft — recomputes
  // whenever the draft changes (e.g. after an applied rewrite) or a JD arrives.
  useEffect(() => {
    if (!draft || !roleReady) return;
    let cancelled = false;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await actorFetch("/api/occ/match", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ cv: cvDataToText(draft), description }), cache: "no-store", signal: controller.signal,
        });
        const data = await response.json();
        if (!cancelled && response.ok && typeof data.coverage === "number") setCoverage(data.coverage);
      } catch {
        // Keep the last coverage; the draft edit still stands.
      }
    })();
    return () => { cancelled = true; controller.abort(); };
  }, [draft, roleReady, description, actorFetch]);

  // `handle` is declared later in render; keep a live ref so the resume effect
  // can dispatch without referencing it before declaration.
  const handleRef = useRef<(intent: Intent, text: string, confirmed?: boolean) => void>(() => {});
  const missing = pending?.chooseCv ? "cv" : pending && !pending.dispatch ? missingDocument(pending.intent, cvReady, roleReady) : null;

  useEffect(() => subscribeConversationDeleted(markDeleted), []);

  // Retain pending bodies only in memory. A reconnect can recover an inactive
  // chat without switching the UI or repeating an AI request.
  useEffect(() => {
    const all = writers.current;
    const reconnect = () => {
      for (const writer of all.values()) {
        const retry = writer.retry;
        if (!retry || writer.writing || writer.blocked) continue;
        cancelWriterRetry(writer);
        writer.failures = 0;
        void retry();
      }
    };
    window.addEventListener("online", reconnect);
    return () => {
      window.removeEventListener("online", reconnect);
      for (const id of all.keys()) discardWriter(all, id);
    };
  }, []);

  // Fetch only titles and metadata. Searches stay local, including when
  // loading another page. A failed page can be retried without losing rows.
  const [pageRequest, setPageRequest] = useState<{ cursor: string | null }>({ cursor: null });
  const [listStatus, setListStatus] = useState<"loading" | "failed" | "ready">("loading");
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const cursor = pageRequest.cursor;
    void (async () => {
      try {
        const url = "/api/occ/conversations" + (cursor ? "?cursor=" + encodeURIComponent(cursor) : "");
        const r = await actorFetch(url, { cache: "no-store", signal: controller.signal });
        if (controller.signal.aborted) return;
        if (r.status === 403) {
          setNextCursor(null);
          setListStatus("ready");
          return;
        }
        if (!r.ok) throw new Error("Chat list unavailable");
        const data = await r.json();
        if (controller.signal.aborted) return;
        if (!Array.isArray(data.conversations)) throw new Error("Invalid chat list");
        const saved: { id: string; title: string; updatedAt?: string }[] = data.conversations;
        const deleted = deletedBackendIds.current;
        setConversations(cs => {
          const known = new Set(cs.map(c => c.backendId));
          const older = saved.filter(c => !deleted.has(c.id) && !known.has(c.id));
          return [...cs, ...older.map(c => ({ id: "saved-" + c.id, title: c.title, backendId: c.id, readOnly: true, at: c.updatedAt ? Date.parse(c.updatedAt) : undefined }))];
        });
        setNextCursor(data.nextCursor ?? null);
        setListStatus("ready");
      } catch {
        if (!controller.signal.aborted) setListStatus("failed");
      }
    })();
    return () => controller.abort();
  }, [pageRequest, actorFetch]);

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
        discardWriter(writers.current, c.id);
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
  }, [busy, conversations, deletedIds, activeDeleted, resetActiveState]);

  function captureSnapshot(): ConvSnapshot {
    return { studioId, linkedJob, input, editor, uploadError, temporaryJob, missingDraft, jobRef, jobApplicationId, original, past, future, proposals, messages, agent, cv, draft, description, cvFileName, roleFileName, coverage, templateId, intPhase, intIndex, intQuestion, lastStructured: lastStructuredRef.current, transcript, sequenceOffset, earlier, historyBefore, cvDocId, resource, feedbackRetry, revision, grounding, historyStart, pending, guided, multiPlan, lastResult, interviewGuidance };
  }

  function applySnapshot(s: ConvSnapshot) {
    setTask(null); setOffer(null);
    setStudioId(s.studioId);
    // Reopening a conversation must not adopt a different chat's role.
    setLinkedJob(s.linkedJob && sameJob({ jd: s.description, workspaceJobRef: s.jobRef, jobApplicationId: s.jobApplicationId }, useTargetStore.getState()));
    setTemporaryJob(s.temporaryJob); setMissingDraft(s.missingDraft); setJobRef(s.jobRef); setJobApplicationId(s.jobApplicationId);
    setOriginal(s.original); setPast(s.past); setFuture(s.future); setProposals(s.proposals); setConfirmation(null);
    setRevision(s.revision); setGrounding(s.grounding);
    setLoadFailed(false); setInput(s.input);
    setMessages(s.messages); setAgent(s.agent); setCv(s.cv); setCvDocId(s.cvDocId); setResource(s.resource); setResourceNotice(""); setDraft(s.draft); setDescription(s.description);
    setCvFileName(s.cvFileName); setRoleFileName(s.roleFileName); setCoverage(s.coverage); setTemplateId(s.templateId);
    setIntPhase(s.intPhase); setIntIndex(s.intIndex); setIntQuestion(s.intQuestion); setFeedbackRetry(s.feedbackRetry); lastStructuredRef.current = s.lastStructured;
    setEditor(s.editor); setUploadError(s.uploadError); setTranscript(s.transcript); setSequenceOffset(s.sequenceOffset); setEarlier(s.earlier); setHistoryBefore(s.historyBefore); setEarlierError(""); setHistoryStart(s.historyStart); setEditMode(false); setPending(s.pending); setGuided(s.guided); setMultiPlan(s.multiPlan);
    setLastResult(s.lastResult); setInterviewGuidance(s.interviewGuidance);
  }
  // A conversation counts as empty when it's a local (unsaved) one the user
  // hasn't interacted with yet — no transcript turns. Saved conversations
  // never qualify. The active one reads live state; others read their snapshot.
  function isEmptyConversation(id: string): boolean {
    const c = conversations.find((x) => x.id === id);
    if (!c || c.readOnly || c.backendId) return false;
    if (id === activeId) return transcript.length === 0 && !cv && !description && !input && !editor;
    const snap = snapshots.current.get(id);
    return !snap || (!snap.transcript.length && !snap.cv && !snap.description && !snap.input && !snap.editor);
  }
  function stashActiveChat() {
    if (historyLoadFailed) return;
    snapshots.current.set(activeId, captureSnapshot());
    // Give unsent work a neutral name without exposing private draft text.
    if (!activeChat?.backendId && !transcript.length) {
      const draftTitle = input || editor || cv || description ? "Draft " + activeId.slice(1) : "New conversation";
      setConversations(cs => cs.map(c => c.id === activeId ? { ...c, title: draftTitle } : c));
    }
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
    const writer = writers.current.get(id);
    const backendId = writer?.backendId ?? c.backendId;
    const pendingCreate = !backendId ? writer?.pending : undefined;
    if (backendId || pendingCreate) {
      historyLock.current = true;
      setHistoryBusy(true);
      try {
        const url = backendId ? `/api/occ/conversations/${encodeURIComponent(backendId)}` : `/api/occ/conversations?createKey=${encodeURIComponent(pendingCreate!.key)}`;
        const response = await actorFetch(url, { method: "DELETE" });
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
    discardWriter(writers.current, id);
    snapshots.current.delete(id);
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
    if (historyLock.current) return;
    historyLock.current = true;
    setHistoryBusy(true);
    try {
      const r = await actorFetch(`/api/occ/conversations/${encodeURIComponent(backendId)}`, { cache: "no-store", headers: { [CHAT_WINDOW_HEADER]: "latest" } });
      if (r.status === 404) { markDeleted(backendId); return; }
      if (!r.ok) throw new Error("Load failed");
      const data = await r.json();
      if (deletedBackendIds.current.has(backendId)) return;
      if (typeof data.conversation?.updatedAt !== "string") throw new Error("Missing conversation version");
      const msgs: { sender: string; text: string; createdAt?: string; record?: ChatRecord }[] = Array.isArray(data.conversation?.messages) ? data.conversation.messages : [];
      const start = data.window?.start ?? 0;
      const total = data.window?.total ?? msgs.length;
      setSequenceOffset(start);
      setHistoryBefore(data.window?.nextBefore ?? null);
      savedVersions.current.set(backendId, { updatedAt: data.conversation.updatedAt, count: total });
      setTranscript(msgs.map((m) => ({ role: m.sender === "you" ? "you" : "OCC", text: m.text, ...(m.record ? { record: m.record } : {}) })));
      // Bring back what the chat was about: the saved CV version and the job description.
      const ctx = data.context as { jobDescription?: string | null; cvDocumentId?: string | null; cv?: SavedDoc | null; workspaceJobRef?: WorkspaceJobRef | null; workspaceApplicationId?: string | null } | undefined;
      const job = typeof ctx?.jobDescription === "string" && ctx.jobDescription.trim().length >= 30 ? ctx.jobDescription : "";
      const deleted = !!ctx?.cvDocumentId && !ctx.cv;
      const restored = restoreResume(data.conversation, total, deleted);
      setHistoryError("");
      setLoadFailed(false);
      setHistoryStart(restored.historyStart);
      setAgent(interpret ? "auto" : restored.composerMode);
      setTemporaryJob(restored.temporaryJob);
      setMissingDraft(restored.draftMissing || deleted);
      const doc = restored.draftMissing ? null : ctx?.cv ?? null;
      const restoredJobRef = job && !restored.temporaryJob && isWorkspaceJobRef(ctx?.workspaceJobRef) ? ctx.workspaceJobRef : null;
      if (job) { setDescription(job); setRoleFileName(""); setJobRef(restoredJobRef); setJobApplicationId(restoredJobRef ? ctx?.workspaceApplicationId ?? null : null); }
      if (doc) openVersion(doc, true);
      // Restoration notice is presentation only; never insert it into saved history.
      savedSig.current.set(backendId, JSON.stringify([total, doc?.id ?? null, job, { ...restored, draftMissing: restored.draftMissing || deleted }, restoredJobRef]));

      for (const m of msgs) {
        push(
          <ChatMessage role={m.sender === "you" ? "user" : "bot"} avatar={m.sender === "you" ? "You" : undefined}>
            {m.text}
          </ChatMessage>,
          m.sender === "you" ? "you" : "OCC", m.createdAt ? Date.parse(m.createdAt) : undefined,
        );
        if (m.record) push(<CardRow><Occ4Record record={m.record} /></CardRow>, "OCC", m.createdAt ? Date.parse(m.createdAt) : undefined);
      }
      push(<ChatMessage role="bot">
        {restoredNote(!!doc, !!job, deleted, doc?.title)}
        {restored.draftMissing && " Your unsaved CV was temporary. Attach it again or choose a saved version."}
        {restored.temporaryJob && " The job description was temporary. Add it again for a targeted response."}
        {" Earlier suggestions and your decisions are shown as a record. Changes still waiting for approval and unsaved edits are not restored, so ask again to continue. No AI request was repeated."}
      </ChatMessage>);
    } catch {
      setLoadFailed(true);
      setHistoryError("Could not load this conversation.");
    } finally {
      historyLock.current = false;
      setHistoryBusy(false);
    }
  }
  async function loadEarlier() {
    if (!activeBackendId || historyBefore === null || busy || historyLock.current || activeDeleted || loadFailed) return;
    const version = savedVersions.current.get(activeBackendId)?.updatedAt;
    if (!version) return;
    historyLock.current = true;
    setHistoryBusy(true);
    setEarlierError("");
    try {
      const query = new URLSearchParams({ before: String(historyBefore), version });
      const response = await actorFetch(`/api/occ/conversations/${encodeURIComponent(activeBackendId)}?${query}`, { cache: "no-store" });
      if (response.status === 404) { markDeleted(activeBackendId); return; }
      if (response.status === 409) {
        setEarlierError("Chat history changed. Retry, or reload the chat after saving your work.");
        return;
      }
      if (!response.ok) throw new Error("Load failed");
      const data: { messages: SavedMessage[]; nextBefore: number | null } = await response.json();
      if (deletedBackendIds.current.has(activeBackendId)) return;
      const thread = threadRef.current;
      if (thread) prependScroll.current = { height: thread.scrollHeight, top: thread.scrollTop };
      setEarlier(previous => [...data.messages, ...previous]);
      setHistoryBefore(data.nextBefore);
    } catch {
      setEarlierError("Could not load earlier messages. Please retry.");
    } finally {
      historyLock.current = false;
      setHistoryBusy(false);
    }
  }

  useLayoutEffect(() => {
    const position = prependScroll.current;
    const thread = threadRef.current;
    if (position && thread) thread.scrollTop = position.top + thread.scrollHeight - position.height;
    prependScroll.current = null;
  }, [earlier]);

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
    cancelWriterRetry(writer);
    writer.failures = 0;
    void writeSnapshot(writer);
  }

  async function writeSnapshot(writer: ChatWriter) {
    const current = () => writers.current.get(activeId) === writer && getStorageScopeState().ready && getStorageScopeState().userId === actorId;
    const id = writer.backendId;
    if (!current() || writer.blocked || writer.writing || (id && deletedBackendIds.current.has(id))) return;
    const latest = saveSig();
    if (id && !writer.pending && savedSig.current.get(id) === latest) return;
    cancelWriterRetry(writer);
    writer.writing = true;
    const title = activeChat && activeChat.title !== "New conversation" ? activeChat.title : chatTitle(transcript[0]?.text || "Conversation", description, []);
    let retryable = false;
    let failed = false;
    try {
      const version = id ? savedVersions.current.get(id) : undefined;
      if (id && !version) throw new Error("Missing chat position");
      if (!writer.pending) {
        const key = crypto.randomUUID();
        const { body, end } = encodeChatSave({
          id, expectedUpdatedAt: version?.updatedAt, createKey: id ? undefined : key,
          appendKey: id ? key : undefined, title,
          resume, context: { cvDocumentId: cvDocId, jobDescription: savedJob || null, ...(savedJobRef ? { workspaceJobRef: savedJobRef } : {}) },
        }, transcript, version?.count ?? 0, sequenceOffset);
        writer.pending = { key, body, end, sig: latest };
      }
      // Never rebuild an uncertain request using newer context or a new key.
      const { body, end, sig } = writer.pending;
      retryable = true;
      const r = await actorFetch("/api/occ/conversations", {
        method: "POST", headers: { "Content-Type": "application/json" }, body,
        signal: AbortSignal.timeout(20000),
      });
      retryable = r.ok || r.status === 408 || r.status === 429 || r.status >= 500;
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
      const data = await r.json();
      if (!current() || (id && deletedBackendIds.current.has(id))) return;
      if (!r.ok || typeof data?.id !== "string" || (id && data.id !== id) || typeof data?.updatedAt !== "string") throw new Error("Save failed");
      const backendId = data.id as string;
      writer.backendId = backendId;
      writer.pending = undefined;
      writer.failures = 0;
      savedVersions.current.set(backendId, { updatedAt: data.updatedAt, count: end });
      if (end === totalCount) savedSig.current.set(backendId, sig);
      setConversations(cs => cs.some(c => c.id === activeId && (c.backendId !== backendId || c.saveError))
        ? cs.map(c => c.id === activeId ? { ...c, backendId, saveError: false } : c) : cs);
      if (deletedBackendIds.current.has(backendId)) return markDeleted(backendId);
      // The exact receipt must be resolved before writing the newest queued snapshot.
      if (end < totalCount || sig !== latest) writer.next ??= () => writeSnapshot(writer);
    } catch {
      failed = true;
    } finally {
      writer.writing = false;
      const next = writer.next;
      writer.next = undefined;
      if (current() && !writer.blocked && !(writer.backendId && deletedBackendIds.current.has(writer.backendId))) {
        if (failed) {
          setConversations(cs => cs.map(c => c.id === activeId ? { ...c, saveError: true } : c));
          if (retryable) {
            writer.failures = (writer.failures ?? 0) + 1;
            writer.retry = next ?? (() => writeSnapshot(writer));
            const delay = chatRetryDelay(writer.failures);
            if (delay !== null && navigator.onLine) writer.retryTimer = setTimeout(() => {
              const retry = writer.retry;
              if (navigator.onLine && retry) void retry();
            }, delay);
          }
        } else if (next) void next();
      }
    }
  }

  // Reflow can move the last reply far outside the viewport. Follow it only
  // if the reader was already at the bottom before the thread changed size.
  useEffect(() => {
    const thread = threadRef.current;
    if (!thread) return;
    let width = thread.clientWidth;
    let height = thread.clientHeight;
    let follow = true;
    function rememberPosition() {
      // A scroll event caused by layout may precede the resize callback.
      if (!thread || width !== thread.clientWidth || height !== thread.clientHeight) return;
      follow = thread.scrollHeight - thread.scrollTop - height <= 24;
    }
    const observer = new ResizeObserver(() => {
      width = thread.clientWidth;
      height = thread.clientHeight;
      if (follow) thread.scrollTop = thread.scrollHeight;
    });
    thread.addEventListener("scroll", rememberPosition, { passive: true });
    observer.observe(thread);
    return () => {
      observer.disconnect();
      thread.removeEventListener("scroll", rememberPosition);
    };
  }, [activeId, activeDeleted]);

  // One scroll per rendered update, even when restoring hundreds of turns.
  useEffect(() => {
    const thread = threadRef.current;
    if (thread) thread.scrollTop = thread.scrollHeight;
  }, [messages, activeId]);

  function push(node: ReactNode, from: Msg["from"] = "OCC", at = messageTime()) {
    const id = idRef.current++;
    setMessages((m) => [...m, { id, node, from, at }]);
  }
  // Keep a text transcript (you/OCC turns) for persistence — alongside the rich
  // card messages. The save writer applies the limits per request.
  const logTurn = (role: "you" | "OCC", text: string, record?: ChatRecord) => {
    const at = messageTime();
    setConversations(cs => cs.map(c => c.id === activeId ? { ...c, at, ...(c.saveError ? { saveError: false } : {}) } : c));
    setTranscript(t => [...t, { role, text: text.slice(0, SAVED_TURN_MAX), at: new Date(at).toISOString(), ...(record ? { record } : {}) }]);
  };
  /** Keep what a card showed. It belongs to the message that introduced the card, unless that one is already saved. */
  function keepCard(record: ChatRecord, text = record.title) {
    const at = new Date(messageTime()).toISOString();
    const writer = writers.current.get(activeId);
    const sent = Math.max(savedVersions.current.get(writer?.backendId ?? activeBackendId ?? "")?.count ?? 0, writer?.pending?.end ?? 0);
    setTranscript(turns => {
      const last = turns.at(-1);
      return last?.role === "OCC" && !last.record && sequenceOffset + turns.length > sent
        ? [...turns.slice(0, -1), { ...last, record }] : [...turns, { role: "OCC", text, at, record }];
    });
  }
  const sayUser = (text: string) => { logTurn("you", text); push(<ChatMessage role="user" avatar="You">{text}</ChatMessage>, "you"); };
  const sayBot = (text: string, record?: ChatRecord) => {
    logTurn("OCC", text, record);
    push(<ChatMessage role="bot">{text}</ChatMessage>);
    if (record) push(<CardRow><Occ4Record record={record} /></CardRow>);
  };
  /** The user's decision on a set of changes, with the wording, so it can still be read after a reload. */
  function decision(kind: "approved" | "declined" | "undone" | "redone", c: Pick<NonNullable<typeof confirmation>, "before" | "after" | "edit" | "skipped">, saved?: CvResource): ChatRecord | undefined {
    const changes = recordChanges(c.before, c.after, c.edit);
    if (!changes.length && !saved) return undefined;
    const count = changes.length === 1 ? "1 change" : `${changes.length} changes`;
    const title = { approved: `You approved ${count}`, declined: `You declined ${count}`, undone: "You undid the last change", redone: "You redid the last change" }[kind];
    return chatRecord({ kind, title: changes.length ? title : "You approved a template change", changes, skipped: c.skipped,
      status: kind === "declined" ? "Nothing was applied." : saved ? `Saved in “${saved.title}”.` : "In this chat’s draft. Not saved to a CV yet.",
      ...(saved ? { cv: { id: saved.id, savedAt: saved.updatedAt } } : {}) });
  }
  function declineConfirmation(text = "You declined these changes. Your CV is unchanged.") {
    const record = confirmation ? decision("declined", confirmation) : undefined;
    if (task) clearIntent();
    setConfirmation(null);
    sayBot(text, record);
  }

  function ensureContext(intent: Intent, text: string): boolean {
    const required = missingDocument(intent, cvReady, roleReady);
    if (!required) return true;
    setPending({ intent, text });
    const both = required === "cv" && missingDocument(intent, true, roleReady) === "job";
    const what = both ? "your CV and the job description" : required === "cv" ? "your CV" : "the job description";
    sayBot(`Please add ${what} to continue. I’ll keep your instructions.`);
    return false;
  }
  // Refine — a full-CV, JD-tailored rewrite. Reuses the studio's metered,
  // plan-gated flow: authorizeRefineRun consumes one monthly refine and mints a
  // run token that /api/ai/refine requires. The refined CV is grounded, diffed
  // against the draft, and the user accepts/rejects each change before applying.
  /**
   * Studio may show a result only when this chat works on the very CV and job that are open there.
   * A temporary job never leaves the chat. `needsJob`: the result is about the role itself.
   */
  function sharesStudio(needsJob: boolean, needsCv = true) {
    const scope = getStorageScopeState();
    if (!currentScope(scope) || scope.userId !== actorId || temporaryJob) return false;
    const sameCv = linkedCv && !!draft && draft === useCVStore.getState().cv;
    if (needsCv || cvReady ? !sameCv : false) return false;
    const job = description.trim();
    return job ? job === useTargetStore.getState().jd.trim() : !needsJob;
  }
  /**
   * Bring a finished result into view. Studio follows only if the user is still on the screen they
   * started from with Copilot docked beside it; otherwise the chat offers a link instead.
   */
  function showInStudio(href: string, from: string) {
    const now = surface.current;
    const beside = now.visible && !now.modal && now.pathname === from &&
      (from.startsWith(V4_STUDIO_HREF) || from === V4_COVER_LETTER_HREF);
    if (beside) {
      if (window.location.pathname + window.location.search !== href) onShowResult(href);
      return;
    }
    push(<div className="occ4-chiprow"><button type="button" className="occ4-chip" onClick={() => onOpenStudio(href)}>View in {screenLabel(href)}</button></div>);
  }
  async function runRefine(guidance?: TaskGuidance, chosen?: EvidencePlan, multi?: MultiEditPlan, section?: SectionPlan, subject?: Subject, next?: NextStep) {
    if (!draft) return sayBot("One moment — re-open or re-upload your CV so I can structure it first.");
    if (multi && !guidedCurrent(multi.before)) {
      setMultiPlan(null);
      return sayBot("Your CV changed. Start the edit list again.");
    }
    const scope = getStorageScopeState();
    const from = surface.current.pathname;
    setMultiPlan(null); setGuided(null); setProposals(null);
    setRunning(true);
    sayBot(section ? section.mode === "choose"
      ? `Comparing ${section.groups.reduce((n, g) => n + g.offered.length, 0)} new bullets with your CV. This uses one monthly refine, whatever the number of bullets.`
      : "Preparing your bullets for review." : subject ? `Rewriting only ${subject.label}. This uses one monthly refine.` : multi ? "Preparing your grouped edits for review." : "Preparing suggested edits for your review. This uses one monthly refine.");
    try {
      const outcome = multi
        ? await prepareGroupedCvEdits(multi, () => currentScope(scope) && liveDraftRef.current === multi.before && liveRevision.current === revision, actorId)
        : section ? await runSectionRewrite(section, description, actorId)
        : await refineCv(draft, description, guidance, "Copilot", actorId, chosen, subject);
      if (outcome.kind !== "changes") {
        sayBot(outcome.message);
        if (outcome.kind === "none") goOn(next, draft);
        return;
      }
      const { before, after, changes, edit } = outcome;
      if (section?.note) sayBot(section.note);
      const result: Proposals = { kind: "refine", skipped: flaggedNumbers(changes), before, after, changes, edit, next };
      setProposals(result);
      if (multi) setPreviewOpen(false);
      else remember("refine", guidance, JSON.stringify(changes.map(c => ({ field: c.label, wording: c.after }))));
      keepCard(chatRecord({ kind: "suggested", title: `Suggested edits · ${changes.length}`, changes: changes.map(c => ({ label: c.label, before: c.before.join("\n"), after: c.after.join("\n"), note: c.flags ? `Check this claim. ${c.flags.join(" ")}` : c.why })) }));
      push(<CardRow><Occ4Refine exclusions={result.skipped} onToggle={(n, skip) => toggleExclusion(result, n, skip)} before={before} targeted={!multi && !chosen && roleReady} changes={changes} edit={edit}
        onApply={rejected => approve(result, changes.flatMap((c, i) => rejected.has(c.id) ? [] : [i + 1]))} /></CardRow>);
      if (sharesStudio(false) && before === useCVStore.getState().cv) {
        useStudioResults.getState().setRefine({ ...studioContext(), after, changes, edit });
        showInStudio(V4_REFINE_HREF, from);
      }
    } finally {
      setRunning(false);
    }
  }

  /** Guided requests are bound to the exact live draft, current account and
   * conversation attachment revision, never just a matching employer name. */
  function guidedCurrent(before: CVData) {
    const scope = getStorageScopeState();
    return !busy && !requestLock.current && !historyLock.current && !editor && !loadFailed &&
      currentScope(scope) && scope.userId === actorId && liveRevision.current === revision &&
      before === draft && before === liveDraftRef.current;
  }
  function stopGuided() {
    setGuided(null); setMultiPlan(null);
    sayBot("Cancelled this edit request. No CV changes were made.");
  }
  function chooseGuided(state: GuidedEdit, choice: GuidedChoice, supplied?: string, record = false) {
    if (!guidedCurrent(state.before)) {
      setGuided(null);
      return sayBot("Your CV changed. Start the edit request again.");
    }
    if (record) recordRequest(choice.label);
    const resolved = resolveGuidedChoice(state, choice, supplied);
    if (resolved.kind === "message") return sayBot(resolved.message);
    if (resolved.kind === "evidence") {
      setGuided(resolved.state);
      return sayBot(resolved.message);
    }
    setGuided(null);
    if (resolved.kind === "confirmation") {
      setPreviewOpen(false); setEditMode(false);
      return setConfirmation({ before: resolved.before, after: resolved.after, studio: linkedCv, edit: resolved.edit });
    }
    return void runRefine(undefined, resolved.plan);
  }
  /** Whole entries rewritten from pasted bullets. Returns false when the message is something else. */
  function rewriteSection(text: string, pick?: SectionPick): boolean {
    if (!sectionMode(text)) return false;
    if (!draft) {
      setPending({ intent: "refine", text, chooseCv: true, section: true });
      sayBot("Which CV should I use for this request?");
      return true;
    }
    const planned = planSectionRewrite(draft, text, pick);
    if (!planned) return false;
    if ("question" in planned) {
      if (!planned.choices) setInput(text);
      ask(planned.question, text, (planned.choices ?? []).map(c => ({ ...c, do: "section", text })));
    } else void runRefine({ instruction: planned.plan.ask }, undefined, undefined, planned.plan);
    return true;
  }
  /** Ask one question. With choices, a pop-up lets the user answer in one tap. */
  function ask(question: string, text: string, choices: Choice[]) {
    sayBot(question);
    setClarify(choices.length ? { question, text, choices, before: draft } : null);
  }
  function choose(index: number) {
    if (!clarify || busy || loadFailed || requestLock.current || historyLock.current) return;
    const choice = clarify.choices[index];
    if (choice.do === "say") return send(choice.label);
    setClarify(null);
    recordRequest(choice.label);
    if (clarify.before !== draft) return sayBot("Your CV changed since I asked. Please send the request again.");
    if (choice.do === "rewrite") return rewriteSubject(choice.subject, choice.text);
    if (choice.do === "section") { rewriteSection(choice.text, choice.pick); return; }
    const { context, op, role } = choice;
    if (!context.request) return;
    prepareIntent({ ...context, turns: [...context.turns, role],
      request: { ...context.request, operations: context.request.operations.map((o, i) => i === op ? { ...o, role } : o) } });
  }
  /** "Do that" and "make it shorter" act on the latest subject only. Returns false when the message is something else. */
  function followUp(text: string): boolean {
    if (!draft) return false;
    const follow = resolveFollowUp(draft, text, transcript, previous);
    if (follow.kind === "none") return false;
    clearIntent();
    if (follow.kind === "ask") {
      ask(follow.message, text, follow.subjects.map(subject => ({ do: "rewrite", subject, text,
        label: subject.label[0].toUpperCase() + subject.label.slice(1), hint: subject.hint })));
      return true;
    }
    if (!interpret) { rewriteSubject(follow.subject, text); return true; }
    // The cost is shown before a paid rewrite, and a typed "yes" is never approval.
    sayBot(`I’ll rewrite only ${follow.subject.label}. Nothing else will change, and you review it before it’s applied.`);
    setTask({ turns: [text], question: `Pending action: rewrite ${follow.subject.label}` });
    setOffer({ tool: "refine", text, subject: follow.subject });
    return true;
  }
  /** Say the recommended next step in the chat and show it as a button with its cost. Taking it up in any words, or tapping, runs it. */
  function recommend(lead: string, subject: Subject, text: string) {
    sayBot(`${lead} I can rewrite ${subject.label} next. You review every change before it’s applied.`.trim());
    setOffer({ tool: "refine", text, subject, guided: true });
  }
  function recommendWholeCv(lead: string) {
    sayBot(`${lead} I can refine your whole CV next. You review every change before it’s applied.`.trim());
    setOffer({ tool: "refine", text: CHAT_ACTION_LABEL.refine });
  }
  /** After a recommended edit is applied or finds nothing to change, go on to what is left of the recommendation. */
  function goOn(next: NextStep | undefined, now: CVData | null) {
    if (!next || !draft || !now) return;
    const names = (cv: CVData) => JSON.stringify([cv.experience.map(e => [e.company, e.role]), cv.projects.map(p => p.name)]);
    if (next.rest) {
      // The parts are positions in the CV, so they only hold while its entries are the same.
      if (names(now) === names(draft)) recommend("", next.rest, next.text);
    } else if (roleReady && !actionLock(plan, "match")) {
      sayBot("That covers everything I suggested. Next, I can check how many of the job’s keywords your CV covers now.");
      setOffer({ tool: "match", text: CHAT_ACTION_LABEL.match });
    }
  }
  /** Copilot's reply couldn't be used. Go on from what was being discussed instead of stopping. */
  function recover(text: string): boolean {
    if (offer && !confirmation) {
      sayBot("I didn’t catch that, so nothing changed. My suggestion is still open below.");
      return true;
    }
    if (!draft || confirmation || answering) return false;
    const subject = offerToContinue(draft, text, transcript);
    if (!subject && !requestsWholeCv(draft, text)) return false;
    clearIntent();
    if (!subject) { recommendWholeCv(""); return true; }
    recommend("", subject, text);
    return true;
  }
  function rewriteSubject(subject: Subject, text: string, next?: NextStep) {
    void runRefine(followUpGuidance(subject, text, previous), undefined, undefined, undefined, subject, next);
  }
  function runMultiEdits(plan: MultiEditPlan) { return runRefine(undefined, undefined, plan); }

  // Retained cards may have captured an earlier render. Always checkpoint the
  // live draft and its library association, including saves made since then.
  function commitEdit(before: CVData, next: CVData, inline = false): boolean {
    if (requestLock.current || actionBlocked.current || liveRevision.current !== revision || liveDraftRef.current !== before) return false;
    const checkpoint = { ...sourceRef.current, draft: before };
    setPast(items => [...items.slice(-19), checkpoint]);
    setFuture([]);
    // An edited draft no longer matches the saved version. Undo restores its reference.
    replaceDraft(next, cvDataToText(next), null);
    if (!inline) { setEditMode(false); setPreviewOpen(true); }
    return true;
  }

  function replaceDraft(next: CVData, text: string, docId: string | null, sameCv = true) {
    liveDraftRef.current = next;
    sourceRef.current = { ...sourceRef.current, cv: text, docId };
    lastStructuredRef.current = text;
    setCvDocId(docId);
    setDraft(next);
    setCv(text);
    setConfirmation(null);
    setGuided(null); setMultiPlan(null);
    resetGrounding(sameCv);
  }

  function toggleExclusion(source: Proposals | null, n: number, skip: boolean) {
    if (skip) source?.skipped?.add(n);
    else source?.skipped?.delete(n);
    setConfirmation(null);
  }

  function prepareEdit(source: Proposals, picks: Selection) {
    const current = liveDraftRef.current;
    if (!current) return null;
    if (source.before === current) return selectedDraft(source, picks);
    if (source.kind !== "review" || reviewSources.current.get(current) !== source) return null;
    return selectedDraft({ ...source, before: current }, picks);
  }

  /** Refine applies its card once, so anything not picked was declined. A review is applied one suggestion at a time. */
  function leftOut(source: Proposals, picks: Selection): string[] | undefined {
    if (source.kind !== "refine") return undefined;
    return source.changes.filter((_, i) => source.skipped?.has(i + 1) || picks !== "all" && !picks.includes(i + 1)).map(c => c.label);
  }

  function approve(source: Proposals, picks: Selection) {
    const current = liveDraftRef.current;
    const next = prepareEdit(source, picks);
    if (!next || !current || outdated(false)) return false;
    const step = { before: current, after: next, edit: selectedCvEdit(source, picks) ?? undefined, skipped: leftOut(source, picks), next: source.next };
    if (linkedCv) {
      setPreviewOpen(false);
      setConfirmation({ ...step, studio: true });
      return true;
    }
    if (!commitEdit(current, next)) return false;
    sayBot("Approved changes are in this chat’s draft. Your saved CVs are unchanged.", decision("approved", step));
    goOn(source.next, next);
    if (source.kind === "review") reviewSources.current.set(next, source);
    return true;
  }

  function localRestore(direction: RestoreDirection, scope?: string) {
    const prior = (direction === "undo" ? past : future).at(-1);
    if (!prior || !draft) return sayBot("There are no edits to " + direction + " in this working draft.");
    if (!revisionScopeMatches(scope, { data: draft, template: templateId }, { data: prior.draft, template: prior.templateId })) {
      return sayBot("The latest edit includes a different scope. I won't change unrelated CV content. Say “" + direction + " the last change” to undo or redo the whole working edit.");
    }
    const checkpoint = { ...sourceRef.current, draft };
    if (direction === "undo") {
      setPast(items => items.slice(0, -1));
      setFuture(items => [...items.slice(-19), checkpoint]);
    } else {
      setFuture(items => items.slice(0, -1));
      setPast(items => [...items.slice(-19), checkpoint]);
    }
    setResource(prior.resource);
    setTemplateId(prior.templateId);
    sourceRef.current = { ...sourceRef.current, resource: prior.resource, templateId: prior.templateId };
    replaceDraft(prior.draft, prior.cv, prior.docId);
    setEditMode(false);
    setPreviewOpen(true);
    sayBot(direction === "undo" ? "Undid the last edit. Saved versions are unchanged." : "Redid the last edit. Saved versions are unchanged.",
      decision(direction === "undo" ? "undone" : "redone", { before: draft, after: prior.draft }));
  }

  async function requestRestore(command: RevisionCommand) {
    if (busy || requestLock.current || loadFailed || editor) return;
    if (!draft || draft !== liveDraftRef.current) return sayBot("Choose the CV whose changes you want to restore first.");
    const { direction, scope: section } = command;
    // Keep unsaved working-draft undo/redo separate from persistent history.
    if (!linkedCv && (direction === "undo" ? past.length : future.length)) return localRestore(direction, section);
    if (!linkedCv && (!resource || resourceDirty)) return sayBot("There are no edits to " + direction + " in this working draft. Saved CV history is separate.");
    const studio = useCVStore.getState();
    const expected = linkedCv ? studio.cloudBinding : resource;
    if (!expected) return sayBot("This CV has not been saved yet. Saved revision history is not available.");
    const active = studio.cloudBinding?.id === expected.id;
    if (active && useSyncStore.getState().status === "saving") return sayBot("Studio is saving. Wait for the save to finish, then ask again.");
    const scope = getStorageScopeState();
    if (!currentScope(scope) || scope.userId !== actorId) return;
    const source = sourceRef.current;
    setConfirmation(null);
    setPreviewOpen(false);
    setRunning(true);
    try {
      const result = await fetchRevisionPreview(expected, direction, active);
      if (!currentScope(scope) || liveDraftRef.current !== draft || sourceRef.current.templateId !== source.templateId) return;
      if (active && !studioUnchanged(studio)) return sayBot("Studio changed while checking history. Wait for the save to finish and ask again.");
      if (!result.ok) return sayBot(result.reason === "no-history"
        ? "There are no saved changes to " + direction + " for this CV."
        : "This CV changed or its saved history no longer matches. Reopen the latest CV before restoring.");
      const preview = result.preview;
      if (!sameCvContent({ data: draft, template: templateId }, preview.before) ||
        active && !sameCvContent({ data: studio.cv, template: studio.activeTemplate }, preview.before)) {
        return sayBot("The current draft has unsaved or newer changes. Save or reopen it before restoring saved history.");
      }
      if (!revisionScopeMatches(section, preview.before, preview.after)) {
        return sayBot("The latest saved change doesn't match only that section. I won't restore unrelated content. Say “" + direction + " the last change” to review the whole saved edit.");
      }
      setEditMode(false);
      setConfirmation({ before: draft, after: preview.after.data, template: preview.after.template === templateId ? undefined : preview.after.template,
        studio: linkedCv, restore: { preview, active } });
    } catch {
      if (currentScope(scope)) sayBot("Couldn't read saved CV history. No changes were made.");
    } finally { setRunning(false); }
  }

  /** Keep the Studio changes made while an approval was saving, and let Studio offer the choice. */
  function settle(studio: StudioSnapshot, saved: CvResource) {
    const settled = settleStudioResource(studio, saved);
    if (!settled) useSyncStore.getState().setStatus("error");
    return settled;
  }

  async function applyRestore(restore: { preview: RevisionPreview; active: boolean }, studio: StudioSnapshot) {
    const { preview, active } = restore;
    const scope = getStorageScopeState();
    if (!currentScope(scope) || scope.userId !== actorId) return;
    const expected = linkedCv ? studio.cloudBinding : resource;
    if (!sameResourceRef(expected, preview.expected) || active !== (studio.cloudBinding?.id === preview.expected.id) ||
      !draft || !sameCvContent({ data: draft, template: templateId }, preview.before) ||
      active && (useSyncStore.getState().status === "saving" || !sameResourceRef(studio.cloudBinding, preview.expected) ||
        !sameCvContent({ data: studio.cv, template: studio.activeTemplate }, preview.before))) {
      return sayBot("The CV or Studio changed. Request the restoration again before approving.");
    }
    setRunning(true);
    if (active) useSyncStore.getState().setStatus("saving");
    try {
      const result = await restoreResource(preview, active, writers.current.get(activeId)?.backendId ?? activeBackendId);
      if (!currentScope(scope)) return;
      if (!result.ok) {
        if (active) useSyncStore.getState().setStatus("error");
        return sayBot("The CV or revision history changed before approval. Nothing was restored. Reopen the latest CV and try again.");
      }
      const unchanged = active ? settle(studio, result.resource) : studioUnchanged(studio);
      setPast([]); setFuture([]);
      setTemplateId(result.resource.template);
      setEditMode(false);
      replaceDraft(result.resource.data, cvDataToText(result.resource.data), result.resource.id);
      if (active && unchanged) {
        setStudioId(result.resource.id);
        setResource(null);
        setPreviewOpen(false);
        useStudioResults.getState().setLanded({ cv: result.resource.data, texts: changedText(preview.before.data, result.resource.data) });
      } else {
        setStudioId(undefined);
        setResource(result.resource);
        setPreviewOpen(true);
        void useLibraryStore.getState().refreshFromCloud();
      }
      const action = preview.direction === "undo" ? "Undid" : "Redid";
      sayBot(active && !unchanged ? action + " the saved change. Studio changed while saving, so its local edits were preserved. Reopen the saved CV before continuing."
        : action + " the last saved change to your CV.",
        decision(preview.direction === "undo" ? "undone" : "redone", { before: preview.before.data, after: preview.after.data }, result.resource));
    } catch {
      if (currentScope(scope)) {
        if (active) useSyncStore.getState().setStatus("error");
        sayBot("Could not confirm the restoration. Reopen the saved CV before retrying; your local draft is intact.");
      }
    } finally { setRunning(false); }
  }

  /** What changed, and plainly whether it is saved. Null when there is no CV to compare. */
  async function findComparison(): Promise<Comparison | null> {
    if (confirmation && confirmation.before !== confirmation.after) {
      return { title: "Proposed changes", diff: { before: confirmation.before, after: confirmation.after, edit: confirmation.edit },
        status: "Not applied yet. Approve the changes in the chat to save them." };
    }
    if (!original || !draft) return null;
    const studio = useCVStore.getState();
    const syncing = useSyncStore.getState().status;
    const saved = linkedCv ? studio.cv === draft && syncing !== "saving" && syncing !== "error" : !!cvDocId && !resourceDirty;
    if (versionChanges(original, draft).length) {
      return { title: "Original and working draft", diff: { before: original, after: draft }, status: saved
        ? linkedCv ? "These changes are saved in your Studio CV." : "These changes are saved in your library."
        : linkedCv ? "Studio hasn’t finished saving these changes yet."
        : "These changes are only in this chat’s draft. They aren’t saved or in Studio yet." };
    }
    // A reload or a save starts a new baseline, so the edit the user means is in the saved history.
    const expected = linkedCv ? studio.cloudBinding : resource;
    const none = { title: "No changes", status: "This CV hasn’t changed since you added it to this chat." };
    if (!saved || !expected) return none;
    const scope = getStorageScopeState();
    if (!currentScope(scope) || scope.userId !== actorId) return none;
    setRunning(true);
    try {
      const result = await fetchRevisionPreview(expected, "undo", studio.cloudBinding?.id === expected.id);
      if (!result.ok) return result.reason === "no-history" ? none
        : { title: "Couldn’t compare", status: "This CV changed somewhere else, so I can’t compare it. Reopen the latest CV and try again." };
      // An undo goes from the current CV back to the earlier one.
      const { before: now, after: earlier } = result.preview;
      return versionChanges(earlier.data, now.data).length
        ? { title: "Last saved change", diff: { before: earlier.data, after: now.data }, status: "This change is saved in your CV." }
        : { title: "No text changes", status: "The last saved change was only to the template. The text is the same." };
    } catch {
      return { title: "Couldn’t compare", status: "Couldn’t read this CV’s saved changes. Your CV is not affected. Please try again." };
    } finally { setRunning(false); }
  }
  /** Asked for in the chat: the answer belongs in the chat. */
  async function compareDraft() {
    if (busy || requestLock.current) return;
    const scope = getStorageScopeState();
    const found = await findComparison();
    if (!currentScope(scope) || liveDraftRef.current !== draft) return;
    if (!found) return void runLibrary();
    const { title, diff, status } = found;
    if (!diff) return sayBot(status);
    setPreviewOpen(false);
    logTurn("OCC", `${title}. ${status}`, chatRecord({ kind: "compared", title, status, changes: recordChanges(diff.before, diff.after, diff.edit) }));
    push(<CardRow><CopilotCard title={title} icon={<Spark />}><ComparisonBody diff={diff} status={status} /></CopilotCard></CardRow>);
  }
  /** Asked for on the CV panel: show it there, so the CV, its save state and its buttons stay in view. */
  async function toggleComparison() {
    if (busy || requestLock.current) return;
    if (shownComparison) return setComparison(null);
    const found = await findComparison();
    if (!found || !draft || liveDraftRef.current !== draft) return;
    setEditMode(false);
    setComparison({ ...found, draft, confirmation, linked: linkedCv, dirty: resourceDirty });
  }

  /** Suggestions can only be chosen while the CV they were written for is unchanged. */
  function suggestionsOpen() {
    return !!proposals && !!draft && (proposals.before === draft || reviewSources.current.get(draft) === proposals);
  }

  function requestChanges(picks: Selection) {
    if (!proposals) return sayBot("Run CV Review or Refine first so I can identify the numbered edits.");
    if (!draft || !suggestionsOpen()) {
      // Say what happened and offer the next step, instead of telling the user to go and find it.
      const tool = proposals.kind;
      setTask(null);
      setOffer({ tool, text: CHAT_ACTION_LABEL[tool] });
      return sayBot("Those suggestions were written before your CV last changed, so I haven’t applied them. Would you like new ones?");
    }
    const after = prepareEdit(proposals, picks);
    if (!after) return sayBot("I couldn’t apply that selection safely. Choose numbers with distinct, supported rewrites. No changes were made.");
    setEditMode(false);
    setPreviewOpen(false);
    setConfirmation({ before: draft, after, studio: linkedCv, edit: selectedCvEdit(proposals, picks) ?? undefined, skipped: leftOut(proposals, picks), next: proposals.next });
  }

  async function applyConfirmation() {
    if (!confirmation || busy || editor || requestLock.current) return;
    if ((confirmation.studio || confirmation.restore?.active) && useSyncStore.getState().status === "saving") return;
    const { before, after, studio: linked, template, restore, edit } = confirmation;
    const studio = useCVStore.getState();
    const scope = getStorageScopeState();
    setConfirmation(null);
    if (!currentScope(scope) || scope.userId !== actorId || before !== liveDraftRef.current ||
      (!restore && linkedJob && !sameJob({ jd: description, workspaceJobRef: jobRef, jobApplicationId }, useTargetStore.getState())) ||
      (linked && (!linkedCv || studio.cv !== before || (!!restore && studio.activeTemplate !== templateId) ||
        (studio.cloudBinding?.id ?? null) !== studioId || studio.cloudBinding === undefined || !studio.started))) {
      return sayBot("Your CV or job changed. Request the edits again.");
    }
    if (restore) return applyRestore(restore, studio);
    if (!linked) {
      if (!commitEdit(before, after)) return sayBot("Your draft has changed. Request the edits again.");
      if (proposals?.kind === "review") reviewSources.current.set(after, proposals);
      sayBot("Approved changes are in this chat’s draft. Your saved CVs are unchanged.", decision("approved", confirmation));
      goOn(confirmation.next, after);
      if (task?.proposal === after && task.request?.then) setOffer({ tool: task.request.then, text: task.turns[0] });
      return;
    }
    setRunning(true);
    useSyncStore.getState().setStatus("saving");
    try {
      // The approval is about content, so it keeps whichever template Studio shows now.
      const result = await commitStudioEdit(studio.cloudBinding ?? null,
        { data: before, template: studio.activeTemplate }, { data: after, template: template ?? studio.activeTemplate },
        studio.baseline, writers.current.get(activeId)?.backendId ?? activeBackendId, edit);
      if (!currentScope(scope)) return;
      if (!result.ok) {
        useSyncStore.getState().setStatus("error");
        // Nothing was written. The same approval works once Studio has a saved CV again.
        setConfirmation(confirmation);
        return sayBot("Your saved CV is newer than the one open in Studio, so nothing was applied. Choose which one to keep in Studio, then approve again.");
      }
      useStudioResults.getState().advance(before, result.resource.data);
      const unchanged = settle(studio, result.resource);
      setTemplateId(result.resource.template);
      setEditMode(false);
      setPreviewOpen(false);
      replaceDraft(result.resource.data, cvDataToText(result.resource.data), result.resource.id);
      if (unchanged) {
        setPast([]); setFuture([]);
        setResource(null);
        setStudioId(result.resource.id);
        if (proposals?.kind === "review") reviewSources.current.set(result.resource.data, proposals);
        useStudioResults.getState().setLanded({ cv: result.resource.data, texts: changedText(before, result.resource.data) });
        sayBot("Approved changes applied to your Studio CV.", decision("approved", confirmation, result.resource));
        // The Refine screen has nothing left to decide, so go back to the CV with the changes in it.
        if (surface.current.pathname === V4_REFINE_HREF) showInStudio(V4_STUDIO_HREF, V4_REFINE_HREF);
        goOn(confirmation.next, result.resource.data);
        if (task?.proposal === after && task.request?.then) setOffer({ tool: task.request.then, text: task.turns[0] });
      } else {
        setPast([]); setFuture([]);
        setStudioId(undefined);
        setResource(result.resource);
        void useLibraryStore.getState().refreshFromCloud();
        sayBot("Approved changes were saved. You also edited the CV in Studio while they were saving, and those edits are not saved yet. Choose which version to keep in Studio.", decision("approved", confirmation, result.resource));
      }
    } catch {
      if (currentScope(scope)) {
        useSyncStore.getState().setStatus("error");
        sayBot("Could not confirm the save. Reopen the saved CV before retrying; your local draft is intact.");
      }
    } finally { setRunning(false); }
  }

  async function runReview(guidance?: TaskGuidance) {
    const from = surface.current.pathname;
    setProposals(null);
    setRunning(true);
    sayBot(roleReady ? "Reviewing your CV against the job description…" : "Reviewing your CV…");
    try {
      const cvText = draft ? cvDataToText(draft) : cv;
      const advice = await runCvReview(cvText, description, guidance, "Copilot", actorId);
      const result: Proposals | null = draft ? { kind: "review", skipped: new Set(), before: draft, advice } : null;
      setProposals(result);
      remember("review", guidance, JSON.stringify(advice));
      keepCard(chatRecord({ kind: "suggested", title: "CV review", status: advice.summary, changes: adviceChanges(advice) }));
      push(<CardRow>
        <Occ4Review exclusions={result?.skipped} onToggle={(n, skip) => toggleExclusion(result, n, skip)} advice={advice} draft={draft} onApply={picks => !!result && approve(result, picks)} />
        <div className="occ4-chiprow">
          {(["refine", "simulate", "interview"] as const).map(intent =>
            <button type="button" className="occ4-chip" key={intent}
              onClick={() => { if (!outdated()) handleRef.current(intent, CHAT_ACTION_LABEL[intent]); }}>{CHAT_ACTION_LABEL[intent]}</button>
          )}
        </div>
      </CardRow>);
      if (draft && sharesStudio(false)) {
        useStudioResults.getState().setReview({ ...studioContext(), source: { kind: "review", before: draft, advice, skipped: new Set() } });
        showInStudio(V4_STUDIO_HREF, from);
      }
    } catch (e) {
      sayBot(e instanceof Error ? e.message : "The review failed. Please try again.");
    } finally {
      setRunning(false);
    }
  }

  async function runMatch() {
    setRunning(true);
    sayBot("Comparing the role's keywords against your CV…");
    try {
      const cvText = draft ? cvDataToText(draft) : cv;
      const response = await actorFetch("/api/occ/match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cv: cvText, description }),
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not compare the documents.");
      setLastMatch({ cv: cvText, description, result: data as MatchResult });
      push(<CardRow>{renderMatch(data as MatchResult)}</CardRow>);
    } catch (e) {
      sayBot(e instanceof Error ? e.message : "The comparison failed. Please try again.");
    } finally {
      setRunning(false);
    }
  }

  function handleInlineEdit(field: CvField, text: string) {
    const current = liveDraftRef.current;
    const next = current && writeCvField(current, field, text);
    if (current && next && linkedCv && !resource) {
      setPreviewOpen(false);
      setConfirmation({ before: current, after: next, studio: true });
    } else if (current && next && commitEdit(current, next, true)) {
      // Saved-version preview edits stay local until "Update saved CV".
      setStudioId(undefined);
    }
  }
  function toggleEdit() {
    setComparison(null);
    setEditMode((on) => {
      if (!on) setEditOpenSeq((s) => s + 1);
      return !on;
    });
    setPreviewOpen(true);
  }

  // Hand off to the full Studio — load the working draft (and, for Simulate, the
  // JD) into the shared store, remember which surface to land on, and navigate.
  // The shared CV store is persisted, so the draft survives the route change; the
  // layout retains this conversation while showing the selected Studio tool.
  function outdated(contentSpecific = true) {
    if (actionBlocked.current) return true;
    if (liveRevision.current === revision && (!contentSpecific || liveGrounding.current === grounding)) return false;
    sayBot("The attached documents have changed. Start a new request to use the current documents.");
    return true;
  }
  async function goToStudio(view: "target" | "edit", studio: StudioSnapshot, target: ReturnType<typeof useTargetStore.getState>, benchmark?: CVData) {
    if (outdated() || requestLock.current || !draft) return;
    if (view === "target" && temporaryJob !== liveTemporaryJob.current) {
      sayBot("The job description’s retention setting changed. Run Simulate again before opening Studio.");
      return;
    }
    const targetUnchanged = () => {
      const current = useTargetStore.getState();
      return view !== "target" || current.jd === target.jd && current.jobApplicationId === target.jobApplicationId &&
        sameWorkspaceJobRef(current.workspaceJobRef, target.workspaceJobRef) &&
        current.ideal === target.ideal && current.idealJd === target.idealJd && current.createdAt === target.createdAt;
    };
    const source = sourceRef.current;
    if (!targetUnchanged() || source.templateId !== templateId || liveDraftRef.current !== draft || !studioUnchanged(studio)) {
      sayBot("The Studio or Copilot draft changed. Open Studio again to use the current CV.");
      return;
    }
    const scope = getStorageScopeState();
    if (scope.userId !== actorId || !currentScope(scope)) return;
    setPreviewOpen(false);
    setRunning(true);
    try {
      // A linked job can change in another tab without changing the local
      // target store. Verify its canonical revision before activating a CV.
      const linkedJobCurrent = async () => {
        if (view !== "target" || (!jobRef && !jobApplicationId)) return true;
        const remote = await fetchWorkspaceJob(scope);
        return (!jobRef || sameWorkspaceJobRef(jobRef, remote.job)) &&
          (!jobApplicationId || remote.applications.some(app => app.id === jobApplicationId));
      };
      if (!await linkedJobCurrent()) {
        if (currentScope(scope)) sayBot("The saved workspace job or linked application changed. Your draft is intact. Reopen the job attachment and load the latest workspace job before opening Studio.");
        return;
      }
      if (scope.userId !== actorId || !currentScope(scope)) return;
      const active = await fetchCvResource();
      if (scope.userId !== actorId || !currentScope(scope)) return;
      if (!targetUnchanged() || !studioUnchanged(studio) || !studioMatches(studio, active)) {
        return sayBot("Studio has unsaved or newer changes. Save or reopen its CV before switching. Your Copilot draft is intact.");
      }
      const content = { data: draft, template: templateId };
      const saved = source.resource && sameCvContent(content, source.resource);
      const result = linkedCv && active && active.id === studioId && sameCvContent(content, active)
        ? { ok: true, resource: active }
        : saved && source.resource
        ? await activateResource(source.resource, active)
        : await createResource(content, (draft.basics.fullName.trim().slice(0, 270) || "Untitled") + " — Copilot CV", { expectedActive: active });
      if (scope.userId !== actorId || !currentScope(scope)) return;
      if (!result.ok) return sayBot("A saved CV changed or was deleted. Your draft is intact. Reopen the latest version or save a new one.");
      setResource(result.resource); setCvDocId(result.resource.id);
      if (!await linkedJobCurrent()) {
        if (currentScope(scope)) sayBot("Your CV was saved, but the workspace job changed during the switch. Studio’s local context is preserved. Load the latest workspace job before opening Studio again.");
        return;
      }
      if (scope.userId !== actorId || !currentScope(scope)) return;
      if (!studioUnchanged(studio) || !targetUnchanged()) {
        return sayBot("Your CV was saved, but Studio changed during the switch. Its local edits have been preserved. Reopen the saved CV from your library.");
      }
      adoptStudioResource(result.resource);
      setStudioId(result.resource.id);
      if (view === "target" && roleReady) {
        const store = useTargetStore.getState();
        store.setJobContext(description, jobRef, jobApplicationId);
        if (benchmark && (store.ideal !== benchmark || store.idealJd !== description)) lockTarget(benchmark, description);
      }
      onOpenStudio(view === "target" ? V4_SIMULATE_HREF : V4_STUDIO_HREF);
    } catch {
      if (currentScope(scope)) sayBot("Couldn't open Studio. Your Copilot draft is intact; please try again.");
    } finally { setRunning(false); }
  }
  function openInStudio(view: "target" | "edit", benchmark?: CVData) {
    if (outdated() || !draft || requestLock.current) return;
    if (linkedCv && view === "edit") {
      setPreviewOpen(false);
      return onOpenStudio(V4_STUDIO_HREF);
    }
    if (view === "target" && temporaryJob !== liveTemporaryJob.current) {
      sayBot("The job description’s retention setting changed. Run Simulate again before opening Studio.");
      return;
    }
    const studio = useCVStore.getState();
    const saved = sourceRef.current.resource;
    const saveDraft = linkedCv ? !studio.cloudBinding : !saved || !sameCvContent({ data: draft, template: templateId }, saved);
    const sameSavedCv = linkedCv || (!saveDraft && saved?.id === studio.cloudBinding?.id);
    const switchCv = studio.started && !sameSavedCv;
    const copyTemporaryJob = view === "target" && temporaryJob;
    const target = useTargetStore.getState();
    const switchJob = view === "target" && !!target.jd.trim() && (target.jd.trim() !== description.trim() || target.jobApplicationId !== jobApplicationId || !sameWorkspaceJobRef(target.workspaceJobRef, jobRef));
    const switchBenchmark = !!benchmark && !!target.ideal && benchmark !== target.ideal;
    if (switchCv || copyTemporaryJob || saveDraft || switchJob || switchBenchmark) {
      setPreviewOpen(false);
      push(<CardRow>{renderStudioHandoff(view, switchCv, copyTemporaryJob, saveDraft, switchJob, switchBenchmark, () => void goToStudio(view, studio, target, benchmark))}</CardRow>);
      return;
    }
    void goToStudio(view, studio, target, benchmark);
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
    if (outdated(false)) return;
    if (linkedCv && liveDraftRef.current && sourceRef.current.templateId !== id) {
      setPreviewOpen(false);
      return setConfirmation({ before: liveDraftRef.current, after: liveDraftRef.current, template: id, studio: true });
    }
    if (sourceRef.current.templateId !== id && liveDraftRef.current) {
      const checkpoint = { ...sourceRef.current, draft: liveDraftRef.current };
      setPast(items => [...items.slice(-19), checkpoint]);
      setFuture([]);
      setCvDocId(null);
      sourceRef.current = { ...sourceRef.current, templateId: id, docId: null };
      resetGrounding(true);
    }
    setTemplateId(id);
    setPreviewOpen(true);
  }

  // Simulate the gap — reuses the deterministic keyword match and reframes it as
  // a gap view (covered vs missing terms + a coverage reading). Honest by design:
  // it's keyword overlap with the role, never an AI hiring prediction.
  async function runSimulate(guidance?: TaskGuidance) {
    setRunning(true);
    sayBot("Modelling the gap between your CV and the role…");
    try {
      const cvText = draft ? cvDataToText(draft) : cv;
      const response = await actorFetch("/api/occ/match", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cv: cvText, description }), cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok) return sayBot(typeof data?.error === "string" ? data.error : "Couldn't run the simulation — try again in a moment.");
      const result = data as MatchResult;
      setCoverage(result.coverage);
      push(<CardRow>{renderSimulate(result, () => openInStudio("target"), () => void runFullSimulation(), useStudioBenchmark)}</CardRow>);
      remember("simulate", guidance, JSON.stringify(result));
      if (guidance) {
        try {
          const analysis = await actorFetch("/api/occ/advise", {
            method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
            body: JSON.stringify({ cv: cvText, description, guidance, perspective: "simulation", saveRun: false, useSavedProfile: false }),
          });
          const answer = await analysis.json();
          if (!analysis.ok || !answer?.advice?.summary) throw new Error("Missing perspective");
          sayBot(answer.advice.summary);
          remember("simulate", guidance, answer.advice.summary);
        } catch {
          sayBot("Keyword coverage is ready. I couldn’t generate the requested interpretation. Please try again later.");
        }
      }
    } catch {
      sayBot("Couldn't reach the simulation service. Try again in a moment.");
    } finally {
      setRunning(false);
    }
  }

  function showBenchmark(ideal: CVData, from: string) {
    if (!draft) return;
    const match = targetMatch(draft, ideal, description);
    const scope = getStorageScopeState();
    if (scope.userId !== actorId || !currentScope(scope)) return;
    const exportReport = () => {
      if (!currentScope(scope) || outdated() || requestLock.current) return;
      if (!printGapReport({ label: ideal.basics.title || "Target role", match, baseScore: match.score,
        rankedSkills: rankMissingSkills(draft, ideal, description), rankedSections: rankMissingSections(draft, ideal, description) })) {
        sayBot("The browser blocked the gap report. Allow pop-ups and try again.");
      }
    };
    push(<CardRow>{renderFullBenchmark(draft, ideal, description, () => openInStudio("target", ideal),
      tone => { if (currentScope(scope)) void runBenchmarkRetone(ideal, tone); }, exportReport)}</CardRow>);
    remember("simulate", undefined, JSON.stringify({ score: match.score, metrics: match.metrics, gaps: match.gap.missingSkills }));
    if (sharesStudio(true)) {
      const target = useTargetStore.getState();
      if (target.ideal !== ideal) lockTarget(ideal, target.jd);
      showInStudio(V4_SIMULATE_HREF, from);
    }
  }

  async function runBenchmarkRetone(ideal: CVData, tone: ToneLabel) {
    if (outdated() || requestLock.current || !draft) return;
    const scope = getStorageScopeState();
    if (scope.userId !== actorId || !currentScope(scope)) return;
    setProposals(null);
    setRunning(true);
    sayBot(`Preparing a ${tone.toLowerCase()} tone rewrite for your review. Nothing is applied automatically.`);
    try {
      const result = await requestRetone(draft, { ...analyzeTone(ideal), label: tone }, "Copilot", actorId);
      if (!currentScope(scope) || liveGrounding.current !== grounding || liveRevision.current !== revision || liveDraftRef.current !== draft) return;
      if (!result.ok) return sayBot(`${result.title}: ${result.body}`);
      const changes = diffCv(draft, result.preview.cv);
      if (!changes.length) return sayBot("No wording changes were suggested. Your draft is unchanged.");
      const proposal: Proposals = { kind: "refine", skipped: new Set(), before: draft, after: result.preview.cv, changes };
      setProposals(proposal);
      remember("refine", undefined, JSON.stringify(changes.map(change => ({ field: change.label, wording: change.after }))));
      keepCard(chatRecord({ kind: "suggested", title: `Tone rewrite · ${changes.length}`, changes: changes.map(c => ({ label: c.label, before: c.before.join("\n"), after: c.after.join("\n") })) }));
      push(<CardRow><Occ4Refine voice exclusions={proposal.skipped} onToggle={(n, skip) => toggleExclusion(proposal, n, skip)}
        before={draft} changes={changes} onApply={rejected => !outdated() && approve(proposal, changes.flatMap((change, i) => rejected.has(change.id) ? [] : [i + 1]))} /></CardRow>);
    } finally { setRunning(false); }
  }

  function useStudioBenchmark() {
    if (outdated() || requestLock.current || !draft) return;
    const scope = getStorageScopeState();
    if (scope.userId !== actorId || !currentScope(scope)) return;
    const target = useTargetStore.getState();
    if (!target.ideal || target.idealJd.trim() !== description.trim() || target.jd.trim() !== description.trim()) {
      return sayBot("Studio has no current benchmark for this job description. Run a full simulation or load the matching job first.");
    }
    showBenchmark(target.ideal, surface.current.pathname);
  }

  async function runFullSimulation() {
    if (outdated() || requestLock.current || !draft || !roleReady) return;
    const scope = getStorageScopeState();
    if (scope.userId !== actorId || !currentScope(scope)) return;
    const from = surface.current.pathname;
    setRunning(true);
    sayBot("Building an example ideal candidate. This uses your Studio simulation allowance.");
    try {
      const result = await requestIdealCandidate(description, "Copilot", actorId);
      if (!currentScope(scope) || liveGrounding.current !== grounding || liveRevision.current !== revision) return;
      void useUsageStore.getState().refresh(actorId);
      if (!result.ok) return sayBot(`${result.title}: ${result.body}`);
      showBenchmark(result.ideal, from);
    } finally { setRunning(false); }
  }

  async function runCover(guidance?: TaskGuidance) {
    if (!draft) return sayBot("One moment — re-open or re-upload your CV so I can ground the cover letter in it.");
    const from = surface.current.pathname;
    setRunning(true);
    sayBot("Drafting a cover letter grounded in your CV…");
    try {
      const response = await actorFetch("/api/ai/cover-letter", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cv: draft, jobDescription: description, guidance }), cache: "no-store",
      });
      const data = await response.json();
      if (!data?.ok) {
        return sayBot(typeof data?.error?.message === "string" ? data.error.message : "Couldn't draft the cover letter — try again in a moment.");
      }
      const letter = coerceCoverLetter(typeof data.raw === "string" ? data.raw : "");
      remember("cover", guidance, [letter.opening, ...letter.body, letter.closing, letter.signoff].join("\n"));
      push(<CardRow>{renderCover(letter)}</CardRow>);
      sayBot("Grounded in your draft. When you're happy with the CV, save it to your library.");
      if (sharesStudio(true) && (letter.opening || letter.body.length || letter.closing)) {
        const results = useStudioResults.getState();
        if (results.letter && results.letterEdited) sayBot("The Cover Letter page already has a letter you edited, so I kept it. This draft stays here.");
        else {
          results.setLetter({ letter, cv: draft, templateId, jobDescription: description.trim() }, false);
          showInStudio(V4_COVER_LETTER_HREF, from);
        }
      }
    } catch {
      sayBot("Couldn't reach the cover-letter service. Try again in a moment.");
    } finally {
      setRunning(false);
    }
  }

  // Save — persists the working draft as a NEW private library version (never the
  // active editor CV: makeActive=false), carrying the chosen template.
  // In-chat export of the working draft, via the studio's export functions.
  // PDF rasterises the hidden off-screen #copilot-cv-paper render; Word and text are
  // built from the CVData directly.
  const exportFileName = (c: CVData) => `${c.basics.fullName.trim() || "cv"} CV`;
  async function exportPdf() {
    const c = liveDraftRef.current;
    if (!c) return false;
    return exportCVtoPDF("continuous", exportFileName(c), c, { paperId: "copilot-cv-paper" });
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
      const response = await actorFetch("/api/occ/versions", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) return sayBot(typeof data?.error === "string" ? data.error : "Couldn't load your library — try again in a moment.");
      const docs = (Array.isArray(data.documents) ? data.documents : []) as SavedDoc[];
      push(<CardRow><Occ4Library docs={docs} onOpen={(d) => { if (!actionBlocked.current) void openSavedResource(d.id); }} /></CardRow>);
    } catch {
      sayBot("Couldn't reach your library. Try again in a moment.");
    } finally {
      setRunning(false);
    }
  }
  function openVersion(doc: SavedDoc, quiet = false) {
    if (!quiet) setPending(p => p && ({ ...p, chooseCv: false }));
    if (!quiet) { resetDocumentResults(); setEditMode(false); }
    setCvDocId(doc.id);
    const text = cvDataToText(doc.data);
    startDraft(doc.data);
    setResource({ ...doc, baseline: doc.baseline ?? null, shared: doc.shared ?? false });
    setDraft(doc.data);
    setTemplateId(doc.template || "aurora");
    setCv(text);
    lastStructuredRef.current = text;
    setCvFileName(doc.title);
    if (!quiet && !pending) setPreviewOpen(true);
    if (!quiet) sayBot(`Loaded “${doc.title}” as your working draft.`);
  }

  async function openSavedResource(id?: string, confirmed = false) {
    if (requestLock.current || actionBlocked.current) return;
    // Library cards may persist across further edits. Read the current draft and
    // source rather than relying on the render that produced the card.
    const currentDraft = liveDraftRef.current;
    const source = sourceRef.current;
    const active = useCVStore.getState();
    const usingActive = active.started && active.cv === currentDraft && active.activeTemplate === source.templateId;
    if (!confirmed && !usingActive && currentDraft && (!source.docId || !source.resource ||
      !sameCvContent({ data: currentDraft, template: source.templateId }, source.resource))) {
      const currentRevision = liveRevision.current;
      const currentGrounding = liveGrounding.current;
      setPreviewOpen(false);
      push(<CardRow><CopilotCard title="Replace the Copilot draft?" icon={<Spark />} footer={
        <Button size="sm" onClick={() => {
          if (currentRevision === liveRevision.current && currentGrounding === liveGrounding.current &&
              liveDraftRef.current === currentDraft && sourceRef.current.templateId === source.templateId) void openSavedResource(id, true);
          else sayBot("Your draft changed. Choose a saved CV again to confirm.");
        }}>Open saved CV</Button>
      }><p>Unsaved changes in this conversation will be discarded. Save as a new version first to keep them.</p></CopilotCard></CardRow>);
      return;
    }
    const scope = getStorageScopeState();
    if (scope.userId !== actorId || !currentScope(scope)) return;
    const studio = useCVStore.getState();
    if (id && id !== studio.cloudBinding?.id) return activateSavedCv(id);
    setRunning(true);
    try {
      const saved = await fetchCvResource(id);
      if (scope.userId !== actorId || !currentScope(scope)) return;
      if (!saved) return sayBot(id ? "This CV is no longer available." : "Studio has no saved CV yet.");
      if (!id && (!studioUnchanged(studio) || !studioMatches(studio, saved))) {
        return sayBot("Studio has unsaved or newer changes. Save or reopen its CV before loading it here.");
      }
      if (studio.cloudBinding?.id === saved.id && studioUnchanged(studio) && studioMatches(studio, saved)) {
        openVersion({ ...saved, data: studio.cv });
        setStudioId(saved.id);
      } else openVersion(saved);
    } catch {
      if (currentScope(scope)) sayBot("Couldn't load the saved CV. Your draft is unchanged.");
    } finally { setRunning(false); }
  }

  /** Save the draft over the library CV it came from. With `activate`, that CV also becomes the active one. */
  async function runUpdate(activate = false) {
    if (requestLock.current || !resource || !draft || !resourceDirty) return;
    const scope = getStorageScopeState();
    if (scope.userId !== actorId || !currentScope(scope)) return;
    const studio = useCVStore.getState();
    const activeHere = studio.cloudBinding?.id === resource.id;
    const notice = (message: string) => { setResourceNotice(message); sayBot(message); };
    setResourceNotice("");
    if (activeHere && !studioMatches(studio, resource)) {
      return notice("Studio has unsaved or newer changes to this CV. Your draft is intact. Save as a new version or reopen the latest CV.");
    }
    setRunning(true);
    try {
      const result = await updateResource(resource, { data: draft, template: templateId }, writers.current.get(activeId)?.backendId ?? activeBackendId);
      if (scope.userId !== actorId || !currentScope(scope)) return;
      if (!result.ok) return notice("This saved CV changed or was deleted. Your draft is intact. Save as a new version or reopen the latest CV.");
      setResource(result.resource); setCvDocId(result.resource.id);
      setPast([]); setFuture([]); setOriginal(draft);
      if (activeHere && studioUnchanged(studio)) {
        adoptStudioResource(result.resource);
        setStudioId(result.resource.id);
        setDraft(result.resource.data);
      }
      else void useLibraryStore.getState().refreshFromCloud();
      sayBot(`Saved changes to “${result.resource.title}” in your library.`);
      if (activeHere && !studioUnchanged(studio) && useCVStore.getState().cloudBinding?.updatedAt !== result.resource.updatedAt) {
        notice("Studio changed while saving. Its local edits were preserved; reopen the saved CV to see the updated version.");
      }
      if (activate && !activeHere) await activateSavedCv(result.resource.id);
    } catch {
      if (currentScope(scope)) notice("Couldn't update the saved CV. Your draft is intact.");
    } finally { setRunning(false); }
  }

  async function runSave() {
    if (requestLock.current) return;
    if (!draft) return sayBot("There's no working draft to save yet — import a CV first.");
    const scope = getStorageScopeState();
    if (scope.userId !== actorId || !currentScope(scope)) return;
    setPreviewOpen(false);
    setRunning(true);
    sayBot("Saving your draft as a new library version…");
    try {
      const name = draft.basics.fullName.trim().slice(0, 270);
      const title = name ? `${name} — tailored CV` : "OCC tailored CV";
      const result = await createResource({ data: draft, template: templateId }, title);
      if (scope.userId !== actorId || !currentScope(scope)) return;
      if (!result.ok) return sayBot("Couldn't save the version — try again in a moment.");
      // A copy of the active CV is only a copy. The chat keeps working on the active CV.
      if (!linkedCv) { setStudioId(undefined); setResource(result.resource); setCvDocId(result.resource.id); }
      void useLibraryStore.getState().refreshFromCloud();
      push(<CardRow>{renderSaved(title, linkedCv)}</CardRow>);
    } catch {
      if (currentScope(scope)) sayBot("Couldn't save the version. Try again in a moment.");
    } finally {
      setRunning(false);
    }
  }

  const interviewCtx = { description, cv: cvReady ? cv : "", guidance: interviewGuidance };

  /** Mirror this practice in Studio, but never over a run the user started or took over there. */
  function shareInterview(values: Partial<InterviewSession>, step?: InterviewQuestion) {
    const { interview, patchInterview } = useStudioResults.getState();
    const free = interview.phase === "idle" || interview.phase === "done";
    if (!sharesStudio(true, false) || !(interview.origin === "Copilot" || !step && free) || step && interview.question !== step) return false;
    patchInterview({ ...values, origin: "Copilot", error: "" });
    return true;
  }
  async function askQuestion(index: number, guidance?: TaskGuidance) {
    if (busy || interviewLock.current || !ensureContext("interview", guidance?.instruction ?? "")) return;
    const from = surface.current.pathname;
    const scope = getStorageScopeState();
    interviewLock.current = true;
    setFeedbackRetry(null);
    if (index === 0) {
      setIntPhase("idle"); setIntQuestion(null); setIntIndex(0);
    }
    setAgent("interview");
    setRunning(true);
    sayBot(index === 0 ? "Let's practise — here's your first question." : "Next question coming up.");
    try {
      const q = await fetchQuestion({ ...interviewCtx, guidance }, index, "Copilot", actorId);
      setInterviewGuidance(guidance);
      setIntQuestion(q);
      setIntIndex(index);
      setIntPhase("question");
      push(<CardRow>{questionCard(q, index)}</CardRow>);
      const shared = shareInterview({ phase: "question", index, question: q, feedback: null, answer: "",
        practice: { context: { ...interviewCtx, guidance }, actorId, generation: scope.generation } });
      if (shared && index === 0) showInStudio(V4_INTERVIEW_HREF, from);
    } catch (e) {
      sayBot(e instanceof Error ? e.message : "Interview coaching failed. Please try again.");
    } finally {
      interviewLock.current = false;
      setRunning(false);
      void useUsageStore.getState().refresh(actorId);
    }
  }

  async function submitAnswer(answer: string, retry?: InterviewAttempt) {
    const q = intQuestion;
    if (!q || busy || interviewLock.current || !answerReady(answer)) return;
    const attempt = retry ?? { context: interviewCtx, index: intIndex, question: q.question, answer };
    interviewLock.current = true;
    setFeedbackRetry(null);
    setInput("");
    setRunning(true);
    try {
      const feedback = await fetchFeedback(attempt.context, attempt.index, attempt.question, attempt.answer, "Copilot", actorId);
      setIntPhase("feedback");
      push(<CardRow>{feedbackCard(feedback, attempt.index, attempt.answer, q)}</CardRow>);
      shareInterview({ phase: "feedback", feedback, answer: attempt.answer }, q);
    } catch (e) {
      sayBot(e instanceof Error ? e.message : "Interview coaching failed. Please try again.");
      setFeedbackRetry(attempt);
      setInput(attempt.answer);
    } finally {
      interviewLock.current = false;
      setRunning(false);
    }
  }

  function nextQuestion(index: number, question: InterviewQuestion | null) {
    if (outdated() || interviewLock.current || requestLock.current) return;
    const current = liveInterview.current;
    if (current.agent !== "interview" || current.phase !== "feedback" ||
        current.index !== index || current.question !== question) {
      push(<ChatMessage role="bot">This interview step is no longer active. Continue from the current question or feedback.</ChatMessage>);
      return;
    }
    if (index + 1 >= MAX_INTERVIEW_TURNS) {
      liveInterview.current = { ...current, phase: "idle" };
      setIntPhase("idle");
      sayBot("That's all five topics — nice work. Switch to CV Review when you're ready to tailor your CV.");
      return;
    }
    void askQuestion(index + 1, interviewGuidance);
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

  function feedbackCard(fb: InterviewFeedback, index: number, answer: string, question: InterviewQuestion): ReactNode {
    const last = index + 1 >= MAX_INTERVIEW_TURNS;
    return (
      <CopilotCard
        title="Feedback"
        icon={<Spark />}
        footer={
          <Button variant="primary" size="sm" onClick={() => nextQuestion(index, question)}>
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

  function selectActiveCv() {
    const studio = useCVStore.getState();
    if (!studio.started || studio.cloudBinding === undefined || busy) return;
    const text = cvDataToText(studio.cv);
    if (text.trim().length < 30 || text.length > 30000) return sayBot("Use a CV with 30 to 30,000 characters of readable text.");
    if (pending && !pending.replaceCv && draft && !linkedCv && (!cvDocId || resourceDirty)) {
      return setPending({ ...pending, replaceCv: true });
    }
    if (!linkedCv || studio.cv !== draft || studio.activeTemplate !== templateId) linkStudioCv(studioTitle);
    setPreviewOpen(false);
    setPending(p => p && ({ ...p, chooseCv: false }));
  }
  /** Work on the very CV that is open in Studio. */
  function linkStudioCv(title: string) {
    const studio = useCVStore.getState();
    resetDocumentResults();
    startDraft(studio.cv);
    setStudioId(studio.cloudBinding?.id ?? null);
    setTemplateId(studio.activeTemplate);
    setCvFileName(title);
    replaceDraft(studio.cv, cvDataToText(studio.cv), studio.cloudBinding?.id ?? null, false);
  }
  /** Make a saved CV the active one in Studio and in this chat. Unsaved work on either side is never replaced. */
  async function chooseSavedCv(id: string) {
    if (requestLock.current || actionBlocked.current) return;
    if (id === useCVStore.getState().cloudBinding?.id) return selectActiveCv();
    if (pending && !pending.replaceCv && draft && !linkedCv && (!cvDocId || resourceDirty)) {
      return setPending({ ...pending, replaceCv: true });
    }
    await activateSavedCv(id);
  }
  async function activateSavedCv(id: string) {
    const scope = getStorageScopeState();
    if (scope.userId !== actorId || !currentScope(scope)) return;
    const studio = useCVStore.getState();
    const same = () => scope.userId === actorId && currentScope(scope);
    setRunning(true);
    try {
      const [active, saved] = await Promise.all([fetchCvResource(), fetchCvResource(id)]);
      if (!same()) return;
      if (!saved) {
        void useLibraryStore.getState().refreshFromCloud();
        return sayBot("This CV is no longer available. Choose another one.");
      }
      const text = cvDataToText(saved.data).trim();
      if (text.length < 30 || text.length > 30000) return sayBot("Use a CV with 30 to 30,000 characters of readable text.");
      if (!studioUnchanged(studio) || !studioMatches(studio, active)) {
        return sayBot("Studio has unsaved or newer changes. Wait for them to save, then choose the CV again.");
      }
      const result = await activateResource(saved, active);
      if (!same()) return;
      if (!result.ok) return sayBot("A saved CV changed or was deleted. Nothing was switched. Please choose again.");
      if (!studioUnchanged(studio)) {
        return sayBot("Studio changed during the switch. Its edits were kept. Please choose the CV again.");
      }
      adoptStudioResource(result.resource);
      linkStudioCv(result.resource.title);
      setEditMode(false); setPreviewOpen(false);
      sayBot(`“${result.resource.title}” is now the active CV here and in CV Studio.`,
        chatRecord({ kind: "cv", title: result.resource.title, changes: [], cv: { id: result.resource.id } }));
      setPending(p => p && ({ ...p, chooseCv: false }));
    } catch {
      if (same()) sayBot("Couldn't open that CV. Nothing was changed. Please try again.");
    } finally { setRunning(false); }
  }

  function handle(intent: Intent, text: string, confirmed = false) {
    if (busy || loadFailed || historyLock.current || requestLock.current) return;
    // The v4 Copilot follows the CV Studio's plan rules, however the action was asked for.
    const lock = intent in CHAT_ACTION_LABEL ? actionLock(plan, intent as ChatIntent) : null;
    if (lock) return push(<CardRow>{renderActionLock(CHAT_ACTION_LABEL[intent as ChatIntent], lock)}</CardRow>);
    const request = agent === "auto" && (!interpret || intent === "default") ? studioRequest(text) : null;
    if (request?.kind === "location") return sayBot(screen ? `CV Studio · ${screen.label}. ${screen.blurb}` : "Open CV Studio to work on a Studio screen.");
    if (request?.field === "screen" && !confirmed) {
      if (!screen) return sayBot("Open CV Studio to work on a Studio screen.");
      sayBot(`CV Studio · ${screen.label}. ${screen.blurb}`);
      if (screen.key !== "edit") return openDocument("job", studioJob);
    }
    if (request?.field === "job") {
      if (request.kind === "read") {
        const job = jobReadContext(description, studioJob, request.source === "studio", temporaryJob);
        return push(<CardRow><CopilotCard title={job.title} icon={<Spark />}>{job.text || "No job description yet."}</CopilotCard></CardRow>);
      }
      // A temporary conversation JD must stay temporary unless the user
      // explicitly requests a Studio edit or opts into retention.
      if (temporaryJob && request.source !== "studio") {
        setUploadError("");
        setEditor({ kind: "job", text: request.value, name: "", temporary: true,
          source: { jd: studioJob, workspaceJobRef: studioJobRef, jobApplicationId: studioApplication } });
        requestAnimationFrame(() => documentField.current?.focus());
        return;
      }
      return openDocument("job", request.value);
    }
    const needsCv = !!request || missingDocument(intent, false, roleReady) === "cv" ||
      ["template", "save", "export"].includes(intent) ||
      (intent === "default" && /\b(my|this|current|active|studio) (cv|resume|summary|experience|skills|headline)\b/i.test(text));
    const explicitStudio = request?.source === "studio" && request.field !== "screen";
    if (explicitStudio && !studioReady) return sayBot("Studio has no available CV. Open or import a CV in Studio first.");
    if (shouldChooseCv({ needsCv, attached: cvReady, studioAvailable: studioReady, confirmed,
      explicitStudio, linkedStudio: linkedCv })) {
      setPending({ intent, text, chooseCv: true });
      sayBot(explicitStudio ? "Confirm which CV to use for this request." : "Which CV should I use for this request?");
      return;
    }
    if (!confirmed && needsCv && !cvReady && !(intent in CHAT_ACTION_LABEL)) {
      setPending({ intent, text, chooseCv: true });
      return sayBot("Please add your CV to continue. I’ll keep your instructions.");
    }
    if (request && draft) {
      if (request.kind === "read") {
        const label = request.field === "title" ? "headline" : request.field;
        const section = sections(draft).find(([name]) => name.toLowerCase() === label);
        return push(<CardRow><CopilotCard title={section?.[0] ?? "Current CV"} icon={<Spark />}>
          <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{section ? section[1].join("\n") || "Not filled in yet." : cv}</div>
        </CopilotCard></CardRow>);
      }
      const edit: CvEdit = { kind: "set-field", section: "basics", field: request.field, expectedValue: draft.basics[request.field], value: request.value };
      const after = previewScopedEdit(draft, edit);
      if (!after) return sayBot("That edit did not match the current CV or would make no change.");
      setPreviewOpen(false);
      return setConfirmation({ before: draft, after, studio: linkedCv, edit });
    }
    if (intent in CHAT_ACTION_LABEL) {
      if (!ensureContext(intent, text)) return;
      setPending(null);
    }
    if (intent === "simulate") return plan === "career" ? void runSimulate(guidanceFor(intent, text, previous)) : void runFullSimulation();
    if (intent === "review") return void runReview(guidanceFor(intent, text, previous));
    if (intent === "refine") {
      if (draft) {
        const multi = planMultiEdit(draft, text);
        if (multi.kind === "invalid") return sayBot(multi.message);
        if (multi.kind === "ready") {
          setProposals(null); setGuided(null);
          if (!multi.plan.paid) return void runMultiEdits(multi.plan);
          setMultiPlan(multi.plan);
          return sayBot("Prepare " + multi.plan.steps.length + " independent edits? This uses " + multi.plan.paid + " monthly " + (multi.plan.paid === 1 ? "refine" : "refines") + ". You can skip any proposed edit before applying.");
        }
        // Exact quoted swaps need no model or guided questions.
        const swap = !!quotedReplacement(text);
        const guidedStart = swap ? { kind: "none" as const } : startGuidedEdit(draft, text);
        if (guidedStart.kind === "guided") {
          setProposals(null); setMultiPlan(null); setGuided(guidedStart.state);
          return sayBot(guidedStart.message);
        }
        if (guidedStart.kind === "message") return sayBot(guidedStart.message);
        const evidence = swap ? { kind: "none" as const } : resolveEvidenceEdit(draft, text);
        if (evidence.kind === "clarify") return sayBot(evidence.message);
        if (evidence.kind === "edit") return void runRefine(guidanceFor(intent, text, previous));
        const explicit = explicitCvEdit(draft, text);
        if (explicit.kind === "clarify") return sayBot(explicit.message ?? "Identify exactly one CV entry and provide the required details. Examples: Add bullet to Acme: your achievement; Add education: University | BSc; Remove bullet 2 from Acme; Deduplicate skills in Backend.");
        if (explicit.kind === "edit") {
          const after = previewScopedEdit(draft, explicit.edit);
          if (!after) return sayBot("That edit did not match the current CV or would make no change.");
          setProposals(null);
          setPreviewOpen(false);
          setEditMode(false);
          return setConfirmation({ before: draft, after, studio: linkedCv, edit: explicit.edit });
        }
      }
      return void runRefine(guidanceFor(intent, text, previous));
    }
    if (intent === "match") return void runMatch();
    if (intent === "template") return runTemplates();
    if (intent === "interview") return void askQuestion(0, guidanceFor(intent, text, previous));
    if (intent === "cover") return void runCover(guidanceFor(intent, text, previous));
    if (intent === "save") return void runSave();
    if (intent === "library") return void runLibrary();
    if (intent === "export") return runExport();
    if (intent === "applications") return runApplications();
    return void runChat(text);
  }
  // Legacy conversational fallback when interpretation is disabled.
  async function runChat(text: string) {
    if (access !== "ok") return push(<CardRow>{renderNoReplies(chatUsage?.cap ?? null, plan === "pro")}</CardRow>);
    setRunning(true);
    try {
      const context = screen ? `Current CV Studio screen: ${screen.label}. ${screen.blurb}\n` : "";
      const response = await actorFetch("/api/occ/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: context.length + text.length <= CHAT_MESSAGE_MAX ? context + text : text,
          // send() queues the new user turn; this render still holds only prior turns.
          history: transcript.slice(Math.max(0, historyStart - sequenceOffset, transcript.length - CHAT_HISTORY_TURNS)).map(({ role, text }) => ({ role, text })),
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
      if (intent) push(<CardRow>{renderChatSuggestion(intent, (i) => { if (!outdated()) handleRef.current(i, text); })}</CardRow>);
      void useUsageStore.getState().refresh(actorId);
    } catch (e) {
      sayBot(e instanceof Error ? e.message : "The Copilot is unavailable right now. Try again in a moment.");
    } finally {
      setRunning(false);
    }
  }

  function recordRequest(value: string) {
    sayUser(value);
    setConversations(cs => cs.map(c => c.id === activeId && !c.backendId && (c.title === "New conversation" || c.title === "Draft " + activeId.slice(1))
      ? { ...c, request: value, title: chatTitle(value, description, otherTitles(cs)) } : c));
  }
  const otherTitles = (cs: ConvMeta[]) => cs.filter(c => c.id !== activeId).map(c => c.title);
  /** A job added after the first message can still name the chat. Saved chats from earlier visits keep their title. */
  function retitle(job: string) {
    setConversations(cs => cs.map(c => c.id === activeId && c.request ? { ...c, title: chatTitle(c.request, job, otherTitles(cs)) } : c));
  }

  function clearIntent() {
    setTask(null); setOffer(null); setConfirmation(null); setPending(null); setClarify(null);
  }

  function exitPractice() {
    setAgent("auto"); setIntPhase("idle"); setIntQuestion(null); setFeedbackRetry(null);
    setInterviewGuidance(undefined); setIntIndex(0);
  }

  async function previewIntent(plan: MultiEditPlan, context: IntentTask) {
    if (requestLock.current || !draft || plan.before !== draft) return;
    const scope = getStorageScopeState();
    const current = () => currentScope(scope) && liveRevision.current === revision &&
      liveGrounding.current === grounding && liveDraftRef.current === draft;
    setRunning(true);
    try {
      const outcome = await prepareGroupedCvEdits(plan, current, actorId);
      if (!current()) return;
      if (outcome.kind !== "changes") return sayBot(outcome.message);
      const { before, after, edit, changes } = outcome;
      setTask({ ...context, proposal: after, proposed: changes.map(c => c.after.join("\n")) });
      setPreviewOpen(false); setEditMode(false);
      setConfirmation({ before, after, edit, studio: linkedCv });
      const follow = context.request?.then;
      const removed = changes.flatMap(c => {
        const metrics = (s: string) => s.match(/\b\d+(?:[.,]\d+)*(?:%|\s+(?:ms|(?:benchmark )?executions?))?/gi) ?? [];
        const retained = new Set(metrics(c.after.join(" ")));
        return metrics(c.before.join(" ")).filter(metric => !retained.has(metric));
      });
      sayBot(`Review ${changes.map(c => c.label).join(", ")}. Nothing has been saved.` +
        (removed.length ? ` Figures removed or changed: ${removed.join(", ")}. Approve only if the new wording is accurate.` : "") +
        (follow ? ` After approval, I'll offer to ${CHAT_ACTION_LABEL[follow].toLowerCase()}.` : ""));
    } finally {
      setRunning(false);
    }
  }

  function prepareIntent(context: IntentTask) {
    if (!context.request) return;
    if (!draft) {
      if (cvReady) return sayBot("I couldn't read the CV structure. Reopen the CV before editing.");
      setTask(context); setOffer(null);
      setPending({ intent: "refine", text: context.turns[0], chooseCv: true, interpreted: context });
      return sayBot("Which CV should I use? I’ll keep your instructions.");
    }
    const result = planIntent(draft, context.request, context.turns, context.proposal,
      transcript.filter(t => t.role === "you").slice(-CHAT_HISTORY_TURNS).map(t => t.text));
    if ("error" in result) {
      if (!context.proposal) clearIntent();
      setTask({ ...(context.proposal ? task : null), turns: context.turns, question: result.error });
      const choose = result.choose;
      return ask(result.error, context.turns.at(-1) ?? "", (choose?.roles ?? []).map(role => ({ do: "role", label: role, role, op: choose!.op, context })));
    }
    setConfirmation(null); setOffer(null); setProposals(null);
    setTask(context);
    if (result.plan.paid) {
      if (refinesLeft != null && refinesLeft < result.plan.paid) return sayBot("Not enough refines remaining for these changes. No rewrite was generated.");
      return setOffer({ plan: result.plan });
    }
    void previewIntent(result.plan, context);
  }

  /** The user took up the offer in their own words. Its cost is already on screen, and every edit still needs approval. */
  function acceptInWords(targets: string[] | undefined, text: string) {
    if (!offer || confirmation) return sayBot("There is nothing open to accept. Tell me what you'd like to change.");
    if ("plan" in offer) {
      setOffer(null);
      return task ? void previewIntent(offer.plan, task) : undefined;
    }
    if (offer.tool !== "refine" || !draft) { const { tool, text: asked } = offer; clearIntent(); return tool === "compare" ? void compareDraft() : handle(tool, asked); }
    const wanted = targets ? offeredSubject(draft, targets, text, offer.subject?.advice ?? "") : null;
    if (wanted && offer.subject && [...wanted.scope].some(id => !offer.subject!.scope.has(id))) {
      // More than was offered is a new offer, not an acceptance.
      return recommend("", wanted, text);
    }
    const subject = wanted ?? offer.subject;
    const asked = offer.text;
    clearIntent();
    return subject ? rewriteSubject(subject, `${asked}\n${text}`, nextAfter(offer, subject)) : handle("refine", asked);
  }

  function nextAfter(current: Offer, taken: Subject): NextStep | undefined {
    return "plan" in current || !current.guided || !current.subject || !draft ? undefined : { rest: remaining(draft, current.subject, taken), text: current.text };
  }
  function acceptOffer(current: Offer, part?: Subject) {
    if (current !== offer || busy || requestLock.current || outdated()) return;
    setOffer(null);
    if ("plan" in current) return task && void previewIntent(current.plan, task);
    clearIntent();
    if (current.tool === "compare") return void compareDraft();
    if (current.subject) return rewriteSubject(part ?? current.subject, current.text, nextAfter(current, part ?? current.subject));
    handleRef.current(current.tool, current.text);
  }

  function routeIntent(result: IntentResult, text: string) {
    if (result.kind === "tool" && result.tool === "interview" && intPhase === "feedback" && result.transition === "continue") {
      return nextQuestion(intIndex, intQuestion);
    }
    if (result.kind === "tool" && result.tool === "interview-answer" && intPhase === "question") {
      if (!answerReady(text)) return sayBot(`Write an answer of ${ANSWER_MIN}–${ANSWER_MAX} characters.`);
      return void submitAnswer(text);
    }
    if (answering && (result.transition === "cancel" || result.transition === "pause" || result.kind === "edit" || result.kind === "tool")) exitPractice();
    if (result.transition === "cancel") {
      if (confirmation) return declineConfirmation(CANCELLED);
      clearIntent();
      return sayBot(CANCELLED);
    }
    if (result.transition === "pause" && task) {
      setTask({ ...task, paused: true });
      return sayBot("Paused. Your pending changes haven’t been applied.");
    }
    if (result.transition === "resume" && task?.paused) {
      setTask({ ...task, paused: false });
      return sayBot("Resumed. Review the pending request below.");
    }
    // "Do that" after advice with no offer means the advice, so a reply that lost the thread still goes on from it.
    if (!offer && !task && isGoAhead(text) && (result.kind === "clarify" || result.kind === "answer" && !result.offer) && recover(text)) return;
    const prior = continuedTask(draft, task, result, text);
    const turns = prior ? [prior.turns[0], ...prior.turns.slice(1).slice(-3), text] : [text];
    if (result.kind === "answer" || result.kind === "clarify") {
      if (result.transition === "start") clearIntent();
      if (result.kind === "answer") {
        const next = result.offer?.do;
        if (next && next !== "refine" && !actionLock(plan, next)) {
          sayBot(result.text);
          return setOffer({ tool: next, text });
        }
        if (next && next !== "refine" || !draft || confirmation) return sayBot(result.text);
        // The user asked for a rewrite, or Copilot recommended one. Either way they get a button, even if the reply left it out.
        const subject = recommendedSubject(draft, result, text);
        if (subject) return recommend(result.text, subject, text);
        if (next === "refine" || promisesEdits(result.text) || requestsWholeCv(draft, text)) return recommendWholeCv(result.text);
        return sayBot(result.text);
      }
      setTask({ ...prior, turns, question: result.text });
      return ask(result.text, text, (result.options ?? []).map(label => ({ do: "say", label })));
    }
    if (result.kind === "accept") return acceptInWords(result.targets, text);
    if (result.kind === "select") {
      if (!proposals) return sayBot("There are no open suggestions to choose from. Tell me what you'd like to change.");
      clearIntent();
      return requestChanges(result.picks);
    }
    if (result.kind === "edit") {
      if (result.transition === "correct" && !prior) return sayBot("I don’t have a current proposal. Please identify what to change.");
      if (prior?.proposal && prior.request?.operations.some(op => op.action === "move" || op.action === "remove" || op.action === "append")) {
        return sayBot("Cancel or approve the list change before editing its items. Their positions could change.");
      }
      if (prior?.proposal && prior.request && prior.request.operations.length > result.operations.length) {
        return sayBot("Which proposed edits should I keep? Nothing has been changed.");
      }
      const request = prior?.request?.then && !result.then ? { ...result, then: prior.request.then } : result;
      return prepareIntent({ turns, request, proposal: prior?.proposal });
    }
    if (result.tool === "show-proposal") {
      if (confirmation || offer) return sayBot("Review the pending action below. Nothing has been applied.");
      if (suggestionsOpen()) return sayBot("Your suggestions are in the card above. Apply them there, or tell me which ones to use. Nothing has been applied.");
      if (recover(text)) return;
      return sayBot("Nothing is waiting for your review. Tell me what you'd like to change, or ask me to refine your CV.");
    }
    if (result.tool === "interview-answer") return sayBot("Start interview practice before submitting an answer.");
    if (result.tool === "refine") {
      const asked = draft && !confirmation ? requestedRewrite(draft, text) : null;
      if (asked) { clearIntent(); return recommend("", asked, text); }
      if (followUp(text)) return;
    }
    clearIntent();
    const tool = result.tool;
    if (tool in CHAT_ACTION_LABEL) {
      const lock = actionLock(plan, tool as ChatIntent);
      if (lock) return push(<CardRow>{renderActionLock(CHAT_ACTION_LABEL[tool as ChatIntent], lock)}</CardRow>);
    }
    setTask({ turns, question: `Pending action: ${tool}` });
    setOffer({ tool, text });
  }

  /** What "yes" or "start with the summary" would refer to. */
  function offerState() {
    if (!offer || confirmation || task?.paused) return undefined;
    if ("plan" in offer) return { action: "prepare the edits you asked for" };
    const parts = offer.subject && draft ? subjectParts(draft, offer.subject).map(p => p.label) : [];
    return { action: offer.subject ? `rewrite ${offer.subject.label}` : offer.tool in CHAT_ACTION_LABEL ? CHAT_ACTION_LABEL[offer.tool as ChatIntent] : offer.tool,
      ...(parts.length ? { parts } : {}) };
  }

  /** Tailoring is a refine against the attached job, so it is offered with its cost and uses no chat reply. */
  function tailor(text: string): boolean {
    if (!cvReady || !asksToTailor(text)) return false;
    if (!roleReady) { clearIntent(); sayBot("Add the job description with + first. Then I can tailor your CV to it."); return true; }
    clearIntent();
    sayBot("I can rewrite your CV for this job next. You review every change before it’s applied.");
    setOffer({ tool: "refine", text });
    return true;
  }

  async function interpretMessage(text: string) {
    if (access !== "ok") {
      setInput(text);
      return push(<CardRow>{renderNoReplies(chatUsage?.cap ?? null, plan === "pro")}</CardRow>);
    }
    const scope = getStorageScopeState();
    setRunning(true);
    let result: IntentResult | undefined;
    let unavailable = false;
    try {
      const response = await actorFetch("/api/occ/chat", {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({
          interpreter: true, message: text, interview: answering, task: taskContext(task),
          state: copilotState({ proposals, open: suggestionsOpen(), last: previous, screen: screen?.label, offer: offerState(), awaitingApproval: !!confirmation,
            keywords: lastMatch && lastMatch.description === description && lastMatch.cv === (draft ? cvDataToText(draft) : cv)
              ? { coverage: lastMatch.result.coverage, found: lastMatch.result.matchedTerms, missing: lastMatch.result.unverifiedTerms } : undefined }),
          cv: intentIndex(draft, text, [...(task?.turns ?? []), ...transcript.filter(t => t.role === "you").slice(-4).map(t => t.text)]), description: roleReady ? description : "",
          history: transcript.slice(Math.max(0, historyStart - sequenceOffset, transcript.length - CHAT_HISTORY_TURNS)).map(historyTurn),
        }),
      });
      const data = await response.json();
      if (!currentScope(scope) || liveGrounding.current !== grounding || liveRevision.current !== revision || liveDraftRef.current !== draft) return;
      if (response.ok) result = data;
      else if (response.status === 503 && data?.code === "interpreter-unavailable") unavailable = true;
      else if (data?.code === "no-runs") {
        setInput(text);
        return push(<CardRow>{renderNoReplies(chatUsage?.cap ?? null, plan === "pro")}</CardRow>);
      }
      else if (response.status === 502 && recover(text)) return;
      else throw new Error(data?.error || "Unable to interpret the request.");
    } catch (error) {
      if (currentScope(scope)) {
        setInput(text);
        sayBot(error instanceof Error ? error.message : "Copilot couldn't interpret that. Please try again.");
      }
      return;
    } finally {
      setRunning(false);
      if (currentScope(scope)) void useUsageStore.getState().refresh(actorId);
    }
    if (unavailable) {
      sayBot("Limited mode: the interpreter is unavailable. Only explicit commands are supported.");
      const fallback = studioRequest(text) ? "default" : classify(text);
      if (task || offer || answering || fallback === "default" && !studioRequest(text) ||
        fallback === "refine" && !studioRequest(text) && !quotedReplacement(text) &&
          (!draft || explicitCvEdit(draft, text).kind === "none" && resolveEvidenceEdit(draft, text).kind === "none")) {
        setInput(text);
        return sayBot("I couldn't safely continue this request. Try again when Copilot is available.");
      }
      if (fallback !== "default" && fallback !== "refine") return setOffer({ tool: fallback, text });
      // The live handler still sees the in-flight render until React commits.
      return handle(fallback, text);
    }
    if (result) routeIntent(result, text);
  }

  function send(text: string, intent?: Intent) {
    const value = text.trim();
    if (!value || requestLock.current || busy || loadFailed || historyLock.current || interviewLock.current) return;
    setClarify(null);
    if (interpret && !intent) {
      const restore = revisionCommand(value);
      recordRequest(value);
      if (restore && !restore.scope && !/[,;]/.test(value)) {
        clearIntent();
        return void requestRestore(restore);
      }
      // An exact compare only reads the CV, so it also leaves a pending task alone.
      if (draft && !answering && editRequest(value) === "compare") return void compareDraft();
      // "Apply 1 and 3" is exact, so it needs no interpretation and costs no reply.
      const picks = proposals && !answering && !task && !confirmation ? editRequest(value) : null;
      if (picks === "all" || Array.isArray(picks)) return requestChanges(picks);
      if (!answering && !task && !offer && !confirmation && isGoAhead(value) && followUp(value)) return;
      if (!answering && !task && !offer && sectionMode(value)) {
        clearIntent();
        if (rewriteSection(value)) return;
      }
      // "Refine" while a rewrite is on offer takes up that offer. It is not a new, wider request.
      const named = answering || confirmation ? null : namedAction(value);
      const action = named === "refine" && offer && !("plan" in offer) && offer.subject && !/\b(?:cv|resume|résumé)\b/i.test(value) ? null : named;
      if (named && !action) return acceptInWords(undefined, value);
      if (action) {
        setPending(null);
        if (action === "refine" && draft) { clearIntent(); return recommendWholeCv(""); }
        return routeIntent({ kind: "tool", transition: "start", tool: action }, value);
      }
      if (!answering && !confirmation && cvReady && tailor(value)) return setPending(null);
      if (access === "ok") setPending(null);
      // Edits to a CV need the CV. Ask before spending a reply on a request that can't be placed.
      if (access === "ok" && !cvReady && !task && !offer && !answering && requestWithBullets(value)) {
        setPending({ intent: "refine", text: value, chooseCv: true, dispatch: true });
        return sayBot("Which CV should I use for this request?");
      }
      return void interpretMessage(value);
    }
    if (interpret) { setTask(null); setOffer(null); }
    if (!intent && agent === "interview" && intPhase === "feedback") {
      if (isInterviewContinuation(value, intIndex)) nextQuestion(intIndex, intQuestion);
      return;
    }
    if (!intent && agent === "interview" && intPhase === "question" && !answerReady(value)) return;
    if (!intent && agent === "interview" && feedbackRetry && value === feedbackRetry.answer) {
      return void submitAnswer(value, feedbackRetry);
    }
    setConfirmation(null);
    recordRequest(value);
    // A tool applies once. The selected agent only routes composer submissions.
    if (intent) {
      setGuided(null); setMultiPlan(null);
      // Library is part of collecting a missing CV; other explicit tools
      // replace queued actions rather than resuming them unexpectedly.
      if (intent !== "library") setPending(null);
      return handle(intent, value);
    }
    if (agent === "interview" && intPhase === "question") return void submitAnswer(value);
    setPending(null);
    if (guided || multiPlan) {
      const reply = guidedReply(guided, multiPlan, value);
      if (reply.kind === "cancel") return stopGuided();
      if (reply.kind === "generate") return void runMultiEdits(reply.plan);
      if (reply.kind === "choice") return chooseGuided(reply.state, reply.choice, reply.evidence);
      if (reply.kind === "message") return sayBot(reply.message);
      setGuided(null); setMultiPlan(null);
    }
    const restoration = revisionCommand(value);
    if (restoration) return void requestRestore(restoration);
    const command = editRequest(value);
    if (command === "undo") return void requestRestore({ direction: "undo" });
    if (command === "compare") return void compareDraft();
    if (command === "save") return handle("save", value);
    if (command === "invalid") return sayBot("Which edits do you mean? Try “Apply 1 and 3”.");
    if (command) return requestChanges(command);
    if (agent === "auto" || agent === "refine") {
      if (rewriteSection(value)) return;
      if ((isGoAhead(value) || agent === "refine" || classify(value, previous?.intent) === "refine") && followUp(value)) return;
    }
    handle(agent === "auto" ? classify(value, previous?.intent) : agent, value);
  }

  // Studio's CV is offered in the message box, but it joins the chat only when the user adds it.
  const suggestCv = studioReady && !cvReady && !editor && missing !== "cv" && !answering;
  const canSubmit = interpret ? !!input.trim() : answering
    ? intPhase === "question" ? answerReady(input) : isInterviewContinuation(input, intIndex)
    : !!input.trim() || agent !== "auto";
  const candidate = answering || editor || guided || multiPlan || studioRequest(input)?.kind === "write" ? null : detectPaste(input);
  const tooLong = (!answering || interpret) && !candidate && !editor && input.trim().length > INSTRUCTION_MAX;
  function submitMessage() {
    const text = input.trim() || (agent !== "auto" && !answering ? CHAT_ACTION_LABEL[agent] : "");
    if (!text || !canSubmit || busy || loadFailed || tooLong || editor || requestLock.current) return;
    if (candidate && (!interpret || text.length > LONG_PASTE)) {
      setUploadError("");
      setEditor({ ...candidate, name: "", source: candidate.kind === "job" ? { jd: studioJob, workspaceJobRef: studioJobRef, jobApplicationId: studioApplication } : undefined });
      requestAnimationFrame(() => documentField.current?.focus());
      return;
    }
    setInput("");
    send(text);
  }

  function asMessage() {
    if (busy || loadFailed || input.trim().length > INSTRUCTION_MAX) return;
    closeDocument();
    send(input);
    setInput("");
  }

  function openDocument(kind: AttachmentKind, replacement?: string) {
    setGuided(null); setMultiPlan(null);
    setUploadError("");
    const source = { jd: studioJob, workspaceJobRef: studioJobRef, jobApplicationId: studioApplication };
    const useStudio = replacement !== undefined || (!description && !temporaryJob);
    setEditor(kind === "cv" ? { kind, text: pending?.chooseCv ? "" : cv, name: pending?.chooseCv ? "" : cvFileName }
      : useStudio ? { kind, text: replacement ?? studioJob, source, studioPath: replacement !== undefined ? pathname : undefined, name: "", jobRef: studioJobRef, applicationId: studioApplication, temporary: false }
      : { kind, text: description, name: roleFileName, jobRef, applicationId: jobApplicationId, source });
    requestAnimationFrame(() => documentField.current?.focus());
  }
  function closeDocument() {
    setEditor(null);
    setUploadError("");
    requestAnimationFrame(() => inputRef.current?.focus());
  }
  function cancelDocument() {
    if (editor?.kind === "job" && missing === "job") setPending(null);
    closeDocument();
  }
  function chooseTool(tool: typeof TOOLS[number]) {
    setGuided(null); setMultiPlan(null);
    if (tool.id === "cv" || tool.id === "job") return openDocument(tool.id);
    if (tool.id === "studioCv") { sayUser(tool.label); return void openSavedResource(); }
    send(tool.label, tool.id);
  }

  function resetDocumentResults(sameCv = false) {
    setProposals(null); setConfirmation(null); setGuided(null); setMultiPlan(null);
    const nextRevision = Symbol();
    liveRevision.current = nextRevision;
    setRevision(nextRevision);
    resetGrounding(sameCv);
  }
  /** An edit to the same CV keeps the conversation, so "now do the same for my skills" still means something. The
   * interpreter may do this because its edits only accept the user's words or the current CV, never older replies. */
  function resetGrounding(sameCv = false) {
    setTask(null); setOffer(null);
    // Cards can be from earlier renders, so use the live absolute position.
    const next = Symbol();
    liveGrounding.current = next;
    setGrounding(next);
    if (!sameCv || !interpret) setHistoryStart(liveTotalCount.current);
    setCoverage(null);
    setLastResult(undefined);
    setFeedbackRetry(null);
    setIntPhase("idle"); setIntIndex(0);
    setIntQuestion(null);
    setInterviewGuidance(undefined);
    liveInterview.current = { ...liveInterview.current, phase: "idle", index: 0, question: null };
  }
  useEffect(() => { handleRef.current = handle; });
  const refreshStudio = useEffectEvent(() => {
    if (busy || editor || !visible || loadFailed || activeDeleted) return;
    if (studioId === undefined && resource && draft && !resourceDirty && !past.length && !future.length && studioReady && studioBinding?.id === resource.id &&
      studioMatches(useCVStore.getState(), resource)) {
      // A reopened chat about the active CV works on that CV, not on a separate draft of it.
      setStudioId(resource.id);
      setResource(null);
      setCvFileName(studioTitle);
      liveDraftRef.current = studioCv;
      setDraft(studioCv);
      return;
    }
    if (studioId !== undefined && !linkedCv) {
      resetDocumentResults();
      setStudioId(undefined);
      setPending(null);
      sayBot("The active Studio CV changed. Your previous draft is separate. Choose the new CV before continuing.");
    } else if (linkedCv && studioCv === draft && studioTemplate !== templateId) {
      // Only the look changed. Results and a pending approval are about content, so they still stand.
      setTemplateId(studioTemplate);
      setResource(null);
      if (confirmation?.restore) {
        // Undo and redo restore an exact saved state, template included.
        setConfirmation(null);
        sayBot("The template changed. Ask again to undo or redo the last saved change.");
      } else if (confirmation?.template === studioTemplate && confirmation.before === confirmation.after) setConfirmation(null);
    } else if (linkedCv && studioCv !== draft) {
      resetDocumentResults(true);
      setResource(null);
      setPast([]); setFuture([]);
      // Still the same CV, so Compare keeps showing everything that changed since it was added.
      replaceDraft(studioCv, cvDataToText(studioCv), studioId ?? null);
      setTemplateId(studioTemplate);
      setCvFileName(studioTitle);
      setEditMode(false);
      if (confirmation) sayBot("Studio changed. Review the latest CV before requesting edits again.");
    }
    if (linkedJob && !temporaryJob && !sameJob({ jd: description, workspaceJobRef: jobRef, jobApplicationId }, useTargetStore.getState())) {
      resetDocumentResults();
      setDescription(studioJob);
      setRoleFileName("");
      setJobRef(studioJobRef);
      setJobApplicationId(studioApplication);
    }
  });
  useEffect(() => {
    const frame = requestAnimationFrame(() => refreshStudio());
    return () => cancelAnimationFrame(frame);
  }, [visible, busy, editor, activeId, studioId, linkedCv, resource, resourceDirty, studioCv, studioTemplate, studioJob, studioJobRef, studioApplication, linkedJob]);
  const prepareJob = useEffectEvent(() => openDocument("job"));
  useEffect(() => {
    if (!visible || busy || loadFailed || editor || missing !== "job" || !studioJob || temporaryJob || !studioReady) return;
    const frame = requestAnimationFrame(() => prepareJob());
    return () => cancelAnimationFrame(frame);
  }, [visible, busy, loadFailed, editor, missing, studioJob, temporaryJob, studioReady]);
  const resumeRequest = useEffectEvent((next: PendingTask) => {
    setPending(null);
    if (next.section) { rewriteSection(next.text); return; }
    if (next.interpreted) return prepareIntent(next.interpreted);
    if (interpret && next.dispatch) return tailor(next.text) ? undefined : void interpretMessage(next.text);
    handleRef.current(next.intent, next.text, !next.dispatch);
  });
  // Only confirmed attachments can resume a submitted action.
  useEffect(() => {
    if (busy || loadFailed || editor || !pending || missing) return;
    const id = requestAnimationFrame(() => resumeRequest(pending));
    return () => cancelAnimationFrame(id);
  }, [pending, editor, missing, busy, loadFailed]);
  const autosaveChat = useEffectEvent(() => void saveActive());
  useEffect(() => {
    if (!autoSave || busy || activeDeleted || loadFailed || transcript.length === 0 || activeChat?.saveError) return;
    const t = setTimeout(() => autosaveChat(), 1500);
    return () => clearTimeout(t);
  }, [autoSave, busy, activeDeleted, loadFailed, transcript, activeChat?.saveError, activeBackendId, activeId, cvDocId, savedJob, savedJobRef, agent, historyStart, draftMissing, temporaryJob]);
  function removeDocument(kind: AttachmentKind) {
    resetDocumentResults();
    if (kind === "cv") {
      startDraft(null);
      setCv(""); setCvDocId(null); setCvFileName(""); setDraft(null);
      setPreviewOpen(false); setEditMode(false); lastStructuredRef.current = "";
    } else {
      setLinkedJob(false);
      setTemporaryJob(false); setDescription(""); setRoleFileName(""); setJobRef(null); setJobApplicationId(null);
    }
    inputRef.current?.focus();
  }
  function attach(kind: AttachmentKind, text: string, name: string, parsed?: ParsedCV | null) {
    if (kind === "cv") {
      setPending(p => p && ({ ...p, chooseCv: false }));
      const built = cvDataFromParsed(parsed ?? parseCVText(text));
      resetDocumentResults();
      startDraft(built);
      setCv(text); setCvDocId(null); setCvFileName(name); setDraft(built);
      lastStructuredRef.current = text;
      setEditMode(false);
      push(<CardRow>{renderDraftCard(built, name || "pasted CV")}</CardRow>);
    } else {
      resetDocumentResults();
      setDescription(text); setRoleFileName(name); setJobRef(null); setJobApplicationId(null);
    }
  }
  function confirmDocument() {
    if (!editor || busy || loadFailed) return;
    const { kind, name, parsed, instruction } = editor;
    const task = instruction?.trim();
    if (task && task.length > INSTRUCTION_MAX) return setUploadError(`Shorten the instruction to ${INSTRUCTION_MAX.toLocaleString("en")} characters or fewer.`);
    const text = editor.text.trim();
    const isCv = kind === "cv";
    const temporary = editor.temporary ?? temporaryJob;
    if (!isCv && !temporary && ((editor.studioPath && editor.studioPath !== pathname) || (editor.source && !sameJob(editor.source, useTargetStore.getState())))) {
      return setUploadError("Studio’s job description or screen changed. Cancel and reopen the attachment to review it.");
    }
    if (text !== (isCv ? cv : description) || name !== (isCv ? cvFileName : roleFileName) || (isCv && pending?.chooseCv)) {
      if (text.length > (isCv ? 30000 : 15000)) return setUploadError("Please shorten the document before attaching it.");
      if (isCv && !looksLikeCV(text)) return setUploadError("Include your work experience, skills or education so I can read your CV.");
      if (!isCv && !looksLikeJobDescription(text)) return setUploadError("Include the role and its requirements or responsibilities (at least 30 characters).");
      attach(kind, text, name, parsed);
    }
    if (!isCv) {
      // A temporary job is never stored with the chat, and that includes its title.
      retitle(temporary ? "" : text);
      setTemporaryJob(temporary);
      setLinkedJob(!temporary);
      if (!temporary) useTargetStore.getState().setJobContext(text, editor.jobRef ?? null, editor.applicationId ?? null);
      if (!sameWorkspaceJobRef(jobRef, editor.jobRef ?? null) || jobApplicationId !== (editor.applicationId ?? null)) resetDocumentResults();
      setJobRef(editor.jobRef ?? null); setJobApplicationId(editor.applicationId ?? null);
    }
    if (instruction !== undefined) {
      setInput("");
      if (task) {
        recordRequest(task);
        // Dispatch after the attachment commits, so no task sees old documents.
        const intent = agent === "auto" ? classify(task) : agent;
        setPending({ intent, text: task, dispatch: true });
      }
    }
    closeDocument();
  }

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
        const response = await actorFetch("/api/parse", { method: "POST", body: form, cache: "no-store" });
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
      setEditor({ kind: kind === "cv" ? "cv" : "job", text, name: file.name, parsed: structured, temporary: editor?.temporary, source: editor?.source });
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "Could not read that document.");
    } finally {
      setUploading(null);
    }
  }

  const DraftTemplate = draft ? getTemplate(templateId).Component : null;

  const timeline: { key: string; node: ReactNode; at?: number; from: Msg["from"] }[] = [
    ...earlier.flatMap(m => [{
      key: `earlier-${m.sequence}`, at: m.createdAt ? Date.parse(m.createdAt) : undefined, from: m.sender === "you" ? "you" as const : "OCC" as const,
      node: <ChatMessage role={m.sender === "you" ? "user" : "bot"} avatar={m.sender === "you" ? "You" : undefined}>{m.text}</ChatMessage>,
    }, ...(m.record ? [{ key: `earlier-${m.sequence}-card`, at: m.createdAt ? Date.parse(m.createdAt) : undefined, from: "OCC" as const, node: <CardRow><Occ4Record record={m.record} /></CardRow> }] : [])]),
    ...messages.map(m => ({ ...m, key: String(m.id) })),
  ];
  const panel = (
    <V4CopilotPanel
      chats={conversations.filter(c => !c.backendId || !deletedIds.has(c.backendId)).map((c) => ({ id: c.id, title: c.title, saved: !!c.backendId, at: c.at }))}
      activeId={activeId}
      busy={busy || activeDeleted}
      onNew={newConversation}
      onOpen={switchConversation}
      onDelete={(id) => void deleteConversation(id)}
      listStatus={listStatus}
      hasOlder={!!nextCursor}
      onLoadPage={() => {
        setListStatus("loading");
        setPageRequest({ cursor: listStatus === "failed" ? pageRequest.cursor : nextCursor });
      }}
      autoSave={plan === undefined ? undefined : autoSave}
      onSave={() => void saveActive()}
      saveLabel="Saved chats are on Career"
      canSave={!busy && !activeDeleted && !loadFailed && transcript.length > 0 && plan === "career"}
      compact={compact}
      drawerOpen={drawerOpen}
      onChoose={drawerOpen ? closeNav : () => setNavOpen(false)}
    />
  );
  const mainEl = (
      <div className="occ4-main">
        {(historyError || activeChat?.conflict) && <p role="alert">{historyError || activeChat?.conflict}</p>}
        {historyLoadFailed && activeBackendId && (
          <button type="button" className="occ4-chip" disabled={busy}
            onClick={() => void loadSavedTranscript(activeBackendId)}>Retry loading chat</button>
        )}
        <header className="occ4-head">
          <button type="button" className="occ4-navtoggle" aria-label="Conversations" ref={navButtonRef} aria-expanded={drawerOpen} onClick={() => setNavOpen(true)}>☰</button>
          <strong className="occ4-chat-title">{activeChat?.title}</strong>
          <DocumentStatus cvReady={cvReady} roleReady={roleReady} disabled={busy || loadFailed || !!editor} onOpen={openDocument} />
          <button
            type="button"
            className={`occ4-pv-toggle${previewOpen ? " on" : ""}`}
            aria-pressed={previewOpen}
            onClick={() => setPreviewOpen((o) => !o)}
          >
            ▦ CV
          </button>
        </header>
        {(screen || studioReady || studioJob) && (
          <div className="occ4-studio-bar">
            <span>CV Studio{screen && ` · ${screen.label}`}</span>
            {studioReady && <span title={studioTitle}>{linkedCv ? "Linked" : "Active"}: {studioTitle}</span>}
            {studioJob && !temporaryJob && <button type="button" disabled={busy || !!editor || !!confirmation || loadFailed}
              onClick={() => openDocument("job", studioJob)}>Studio JD</button>}
          </div>
        )}

        {historyBefore !== null && (
          <div className="occ4-message-history">
            <button type="button" className="occ4-chip" disabled={busy || loadFailed || activeDeleted}
              onClick={() => void loadEarlier()}>Load earlier messages</button>
            {earlierError && <span role="alert">{earlierError}</span>}
          </div>
        )}
        <div className="occ4-thread" ref={threadRef} role="log" aria-label="Conversation messages" aria-live="polite" aria-relevant="additions" aria-busy={busy}>
          <ChatMessage role="bot">
            What would you like to work on? Ask a question or use + to attach a CV or job description.
          </ChatMessage>
          {interpret && !messages.length && !earlier.length && <div className="occ4-chiprow">
            {(["review", "refine", "simulate", "interview", "cover"] as const).map(tool =>
              <button key={tool} type="button" className="occ4-chip" disabled={busy || loadFailed || !!editor}
                onClick={() => send(CHAT_ACTION_LABEL[tool], tool)}>{CHAT_ACTION_LABEL[tool]}</button>)}
          </div>}
          {timeline.map((m, i) => (
            <div key={m.key} className="occ4-turn">
              {m.at !== undefined && (i === 0 || timeline[i - 1].at === undefined || !sameDay(timeline[i - 1].at!, m.at)) && <p className="occ4-day">{dayLabel(m.at)}</p>}
              {m.node}
              {m.at !== undefined && <time className={`occ4-time occ4-time--${m.from}`} dateTime={new Date(m.at).toISOString()} title={fullTime(m.at)}>{clockTime(m.at)}</time>}
            </div>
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
          {task?.paused && <div className="occ4-chiprow">
            <button type="button" className="occ4-chip" disabled={busy} onClick={() => setTask({ ...task, paused: false })}>Resume request</button>
            <button type="button" className="occ4-chip" disabled={busy} onClick={clearIntent}>Dismiss</button>
          </div>}
          {offer && !task?.paused && !editor && (
            <div className="occ4-chiprow" role="group" aria-label="Suggested action">
              <button type="button" className="occ4-chip" disabled={busy || loadFailed} onClick={() => acceptOffer(offer)}>
                {"plan" in offer ? `Prepare edits · ${offer.plan.paid} refine${offer.plan.paid === 1 ? "" : "s"}`
                  : offer.tool === "compare" ? "Compare drafts"
                  : offer.subject ? `Rewrite ${offer.subject.label} · 1 refine`
                  : offer.tool in CHAT_ACTION_LABEL ? CHAT_ACTION_LABEL[offer.tool as ChatIntent] +
                    (offer.tool === "refine" ? " · 1 refine" : offer.tool === "interview" ? " · 1 question" : "")
                  : TOOLS.find(t => t.id === offer.tool)?.label}
              </button>
              {!("plan" in offer) && offer.subject && draft && subjectParts(draft, offer.subject).map(part => (
                <button key={part.label} type="button" className="occ4-chip" disabled={busy || loadFailed} onClick={() => acceptOffer(offer, part)}>Only {part.label} · 1 refine</button>
              ))}
              <button type="button" className="occ4-chip" disabled={busy} onClick={clearIntent}>Dismiss</button>
            </div>
          )}
          {confirmation && !task?.paused && (
            <section className={confirmation.restore ? "occ4-context occ4-restore-confirmation" : "occ4-context"} aria-label="Confirm CV changes">
              <b>{confirmation.restore ? confirmation.restore.preview.direction === "undo" ? "Review undo of saved change" : "Review redo of saved change" : confirmation.studio ? "Review changes to your active Studio CV" : "Review selected edits"}</b>
              {confirmation.restore && <small>{confirmation.restore.preview.source === "studio" ? "Studio" : "Copilot"} edit · {new Date(confirmation.restore.preview.createdAt).toLocaleString()}</small>}
              {confirmation.before !== confirmation.after && <VersionDiff before={confirmation.before} after={confirmation.after} edit={confirmation.edit} />}
              {confirmation.template && <p>Template: {templateId} → {confirmation.template}</p>}
              {confirmation.restore ? <small>Approval restores the exact saved content and updates this CV, including any shared link.</small> : confirmation.studio && <small>Approval updates Studio, including any shared link to this CV.</small>}
              <div className="occ4-context-actions">
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => declineConfirmation()}>Cancel</Button>
                <Button variant="primary" size="sm" disabled={busy || loadFailed || (!!confirmation.studio || !!confirmation.restore?.active) && studioSaving} onClick={applyConfirmation}>
                  {confirmation.restore ? confirmation.restore.preview.direction === "undo" ? "Approve undo" : "Approve redo" : confirmation.studio ? "Approve and update Studio" : "Apply to draft"}
                </Button>
              </div>
            </section>
          )}
          {!editor && !confirmation && <Occ4GuidedEdit guided={guided} multiPlan={multiPlan} disabled={busy || loadFailed}
            onChoose={chooseGuided} onGenerate={runMultiEdits} onCancel={stopGuided} />}
          {clarify && !editor && !confirmation && !pending && !task?.paused && (
            <Occ4Clarify question={clarify.question} choices={clarify.choices} disabled={busy || loadFailed} onChoose={choose}
              note={clarify.choices[0].do === "rewrite" ? "Uses 1 monthly refine. You review the change before it is saved." : undefined}
              onOther={() => {
                if (!task) setInput(clarify.text);
                setClarify(null);
                requestAnimationFrame(() => inputRef.current?.focus());
              }}
              onClose={() => { clearIntent(); inputRef.current?.focus(); }} />
          )}
          {pending && missing === "cv" && !editor && (studioReady || savedCvs > 0) && (
            <Occ4CvPicker disabled={busy || loadFailed} replacing={!!pending.replaceCv}
              active={studioReady ? { title: studioTitle, cv: studioCv, template: studioTemplate } : null}
              onActive={selectActiveCv} onChoose={id => void chooseSavedCv(id)} onLibrary={() => onOpenStudio(V4_LIBRARY_HREF)} />
          )}
          {pending && missing && !editor && (
            <div className="occ4-chiprow">
              {pending.replaceCv && <small>This replaces your unsaved chat CV. Cancel and save it first to keep it.</small>}
              {missing === "cv" && cvReady && !linkedCv && <button type="button" className="occ4-chip" disabled={busy || loadFailed}
                onClick={() => setPending({ ...pending, chooseCv: false })}>Use chat CV</button>}
              <button type="button" className="occ4-chip" disabled={busy || loadFailed} onClick={() => openDocument(missing)}>
                {missing === "cv" ? studioReady ? "Upload new CV" : "Add CV" : "Add job description"}
              </button>
              <button type="button" className="occ4-chip" disabled={busy} onClick={clearIntent}>Cancel request</button>
            </div>
          )}
          {editor && (
            <div className="occ4-context" role="group" aria-label={editor.kind === "cv" ? "CV attachment" : "Job attachment"}
              onKeyDown={e => { if (e.key === "Escape" && !busy) { e.preventDefault(); e.stopPropagation(); cancelDocument(); } }}>
              <div className="occ4-field">
                <div className="occ4-field-head">
                  {editor.instruction !== undefined ? (
                    <div className="occ4-detect" role="group" aria-label="How should I use this text?">
                      <span>Use as</span>
                      {(["cv", "job"] as const).map(kind => (
                        <button key={kind} type="button" className="occ4-chip" aria-pressed={editor.kind === kind}
                          onClick={() => { setUploadError(""); setEditor({ ...editor, kind, jobRef: null, applicationId: null }); }}>
                          {kind === "cv" ? "CV" : "Job description"}
                        </button>
                      ))}
                    </div>
                  ) : <span>{editor.kind === "cv" ? "Your CV" : "Job description"}</span>}
                  {editor.instruction === undefined && <label className={`occ4-upload${busy ? " disabled" : ""}`}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                      <path d="M12 16V4M7 9l5-5 5 5M4 20h16" />
                    </svg>
                    {uploading ? "Reading…" : "Upload PDF / DOCX / TXT"}
                    <input type="file" aria-label={editor.kind === "cv" ? "Upload CV" : "Upload job description"}
                      accept=".pdf,.docx,.txt" disabled={busy || loadFailed}
                      onChange={e => void uploadDocument(editor.kind === "cv" ? "cv" : "jobDescription", e)} />
                  </label>}
                </div>
                <textarea disabled={busy || loadFailed} ref={documentField} aria-label={editor.kind === "cv" ? "CV text" : "Job description"}
                  value={editor.text} onChange={e => {
                    setUploadError("");
                    setEditor({ ...editor, text: e.target.value, name: "", parsed: null });
                  }}
                  placeholder={editor.kind === "cv" ? "…or paste your CV text" : "…or paste the role's job description"} rows={5} />
                {editor.instruction !== undefined && (
                  <input className="occ4-request" aria-label="Instruction" placeholder="Optional instruction"
                    value={editor.instruction} onChange={e => setEditor({ ...editor, instruction: e.target.value })} />
                )}
                {editor.instruction !== undefined && (editor.kind === "cv" ? cvReady : roleReady) && (
                  <span className="occ4-context-note">This replaces the current {editor.kind === "cv" ? "CV" : "job description"} in this chat.</span>
                )}
                {editor.name && <p className="occ4-file">{editor.name}</p>}
              </div>
              {editor.kind === "job" && editor.instruction === undefined && (
                <WorkspaceJobControls value={{ description: editor.text, applicationId: editor.applicationId ?? null }}
                  binding={editor.jobRef ?? null} temporary={editor.temporary ?? temporaryJob} disabled={busy || loadFailed} compact
                  onApplication={applicationId => setEditor(current => current?.kind === "job" ? { ...current, applicationId } : current)}
                  onLoad={(job: WorkspaceJob) => setEditor(current => current?.kind === "job" ? { ...current, text: job.description, name: "", jobRef: { id: job.id, updatedAt: job.updatedAt }, applicationId: job.applicationId } : current)}
                  onSaved={(job: WorkspaceJob) => setEditor(current => current?.kind === "job" ? { ...current, text: job.description, jobRef: { id: job.id, updatedAt: job.updatedAt }, applicationId: job.applicationId } : current)} />
              )}
              {(autoSave || plan === undefined) && (editor.kind === "job" ? (
                <label className="occ4-retention">
                  <input type="checkbox" checked={!(editor.temporary ?? temporaryJob)} disabled={busy}
                    onChange={e => setEditor({ ...editor, temporary: !e.target.checked })} />
                  <span>Save this job description with the chat<small>Turn off to keep the attachment temporary. Chat messages still save on Career.</small></span>
                </label>
              ) : (
                <p className="occ4-context-note">Save your CV to the library to reopen it later. Chat history stores only a link to a saved version.</p>
              ))}
              {uploadError && <p className="occ4-upload-error" role="alert">{uploadError}</p>}
              {editor.kind === "job" && !(editor.temporary ?? temporaryJob) && <>
                {editor.source?.jd && editor.source.jd !== editor.text && <Diff oldText={editor.source.jd} newText={editor.text} grounded={false} why="Review the change to Studio’s job description." />}
                <small>Confirming updates the job description in Studio on this device.</small>
              </>}
              <div className="occ4-context-actions">
                {editor.instruction !== undefined && input.trim().length <= INSTRUCTION_MAX && (
                  <Button variant="ghost" size="sm" disabled={busy || loadFailed} onClick={asMessage}>Send as message</Button>
                )}
                {editor.instruction === undefined && editor.kind === "cv" && (
                  <Button variant="ghost" size="sm" disabled={busy || loadFailed} onClick={() => { closeDocument(); void runLibrary(); }}>
                    Choose from library
                  </Button>
                )}
                <Button variant="ghost" size="sm" disabled={busy} onClick={cancelDocument}>Cancel</Button>
                <Button variant="primary" size="sm" disabled={busy || loadFailed || !editor.text.trim()} onClick={confirmDocument}>
                  {editor.studioPath && !(editor.temporary ?? temporaryJob) ? "Approve and update Studio" : editor.instruction === undefined ? "Done" : editor.instruction.trim() || pending ? "Attach & continue" : "Attach"}
                </Button>
              </div>
            </div>
          )}
          {agent === "interview" && feedbackRetry && (
            <div role="alert" className="occ4-rec-apply">
              <span>Your answer is preserved. Retry feedback without submitting another answer.</span>
              <Button variant="primary" size="sm" disabled={busy || loadFailed} onClick={() => void submitAnswer(feedbackRetry.answer, feedbackRetry)}>Retry feedback</Button>
            </div>
          )}
          {activeChat?.saveError && !loadFailed && !activeDeleted && (
            <div className="occ4-save-retry">
              <span role="status">Chat not saved yet.</span>
              <button type="button" className="occ4-chip" disabled={busy} onClick={saveActive}>Retry save</button>
            </div>
          )}
          {answering && input.trim() && !canSubmit && (
            <p className="occ4-input-hint" role="status">{intPhase === "question"
              ? `Write an answer of ${ANSWER_MIN}–${ANSWER_MAX} characters.`
              : 'Type “Next question” to continue, or choose another mode.'}</p>
          )}
          {tooLong && <p role="alert">Use up to {INSTRUCTION_MAX.toLocaleString("en")} characters for instructions. Use + for documents.</p>}
          {interpret && answering && <div className="occ4-chiprow">
            Interview practice
            <button type="button" className="occ4-chip" disabled={busy} onClick={exitPractice}>Exit practice</button>
          </div>}
          {interpret && !editor && candidate && input.trim().length <= LONG_PASTE && (
            <button type="button" className="occ4-chip" disabled={busy} onClick={() =>
              setEditor({ ...candidate, name: "", source: candidate.kind === "job" ? { jd: studioJob, workspaceJobRef: studioJobRef, jobApplicationId: studioApplication } : undefined })}>
              Attach as document instead
            </button>
          )}
          <div className="occ4-box" hidden={!!confirmation && !task?.proposal || editor?.instruction !== undefined}>
            {(cvReady || roleReady || suggestCv) && (
              <div className="occ4-documents">
                {suggestCv && (
                  <button type="button" className="occ4-suggested" disabled={busy || loadFailed} onClick={selectActiveCv}
                    aria-label={`Add active CV: ${studioTitle}`} title={`Add ${studioTitle} to this chat`}>
                    <span aria-hidden>+</span><span>{studioTitle}</span>
                  </button>
                )}
                {(["cv", "job"] as const).map(kind => {
                  const isCv = kind === "cv";
                  if (isCv ? !cvReady : !roleReady) return null;
                  const label = isCv ? "CV" : "job description";
                  const name = isCv ? cvFileName || "CV" : roleFileName || (jobRef ? "Workspace job" : "Job description");
                  return (
                    <div className="occ4-document" key={kind}>
                      <button type="button" disabled={busy || loadFailed || !!editor} title={name}
                        aria-label={`Preview ${label}`} onClick={() => openDocument(kind)}>{name}</button>
                      <button type="button" disabled={busy || loadFailed || !!editor}
                        aria-label={`Remove ${label}`} onClick={() => removeDocument(kind)}>×</button>
                    </div>
                  );
                })}
              </div>
            )}
            <textarea rows={1}
              ref={inputRef}
              hidden={editor?.instruction !== undefined}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && e.repeat && !e.shiftKey) { e.preventDefault(); return; }
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  submitMessage();
                }
              }}
              placeholder={
                running
                  ? "Working…"
                  : agent === "interview" && intPhase === "question"
                    ? "Type your answer…"
                    : agent === "interview" && intPhase === "feedback"
                      ? intIndex + 1 >= MAX_INTERVIEW_TURNS ? "Type Finish…" : "Type Next question…"
                      : task?.proposal ? "Adjust this proposal…" : interpret || agent === "auto" ? "Message Copilot…" : CHAT_ACTION_LABEL[agent]
              }
              aria-label="Message the Career Copilot"
              disabled={busy || loadFailed}
            />
            <ComposerMenu label="Tools and attachments" items={TOOLS} disabled={busy || loadFailed || !!editor} onChoose={chooseTool}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M5 12h14M12 5v14" /></svg>
            </ComposerMenu>
            {!interpret && <ComposerMenu label={`Agent: ${agentLabel}`}
              items={COPILOT_AGENTS} selected={agent} disabled={busy || loadFailed || !!editor}
              onChoose={item => {
                if (item.id !== agent) { setPending(null); setGuided(null); setMultiPlan(null); }
                setAgent(item.id);
                inputRef.current?.focus();
              }}>
              <span className="occ4-mode-dot" aria-hidden />
              <span className="occ4-mode-label">{agentLabel}</span>
              <svg className="occ4-mode-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                <path d="M6 9l6 6 6-6" />
              </svg>
            </ComposerMenu>}
            <button
              type="button"
              className="occ4-send"
              aria-label="Send"
              disabled={!!editor || !canSubmit || tooLong || busy || loadFailed}
              onClick={submitMessage}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                <path d="M22 2L11 13M22 2l-7 20-4-9-9-4z" />
              </svg>
            </button>
          </div>
        </div>
      </div>
  );
  const paperEl = draft && DraftTemplate ? (
        <div id="copilot-cv-paper" aria-hidden className="occ4-export-paper">
          <ReadOnlyCvPreview><DraftTemplate cv={draft} /></ReadOnlyCvPreview>
        </div>
  ) : null;
  const previewEl = previewOpen ? (
<aside className="occ4-preview" aria-label="Working CV preview">
          <div className="occ4-pv-head">
            <DocumentStatus cvReady={cvReady} roleReady={roleReady} disabled={busy || loadFailed || !!editor} onOpen={openDocument} preview />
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
          {draft && resource && <div className="occ4-resource-status">
            <div className="occ4-resource-text"><strong>{resource.title}</strong><span>{resourceDirty ? "Unsaved changes" : "Saved CV"}{resource.shared ? " · Shared link" : ""}</span>{separateCopy && <span>This is not your active CV. Edits here don’t change the CV in Studio.</span>}{resourceDirty && resource.shared && <span>Updating also changes your shared link.</span>}</div>
            <div className="occ4-resource-actions">
              {resourceDirty && <Button size="sm" variant={separateCopy ? "ghost" : undefined} disabled={busy || loadFailed || !!editor} onClick={() => void runUpdate()} title={resource.shared ? "Changes will also appear on your shared CV link" : undefined}>{separateCopy ? "Update this copy" : "Update saved CV"}</Button>}
              {separateCopy && <Button size="sm" disabled={busy || loadFailed || !!editor} onClick={() => void (resourceDirty ? runUpdate(true) : activateSavedCv(resource.id))}>{resourceDirty ? "Save and make active" : "Make active"}</Button>}
            </div>
          </div>}
          {resourceNotice && <p className="occ4-resource-notice" role="status">{resourceNotice}</p>}
          {draft && (past.length > 0 || future.length > 0 || resourceDirty || linkedCv && !!studioBinding || !!resource) && (
            <div className="occ4-version-actions">
              <button type="button" className="occ4-chip" disabled={(!past.length && !linkedCv && (!resource || resourceDirty)) || busy || loadFailed || !!editor} onClick={() => void requestRestore({ direction: "undo" })}>Undo</button>
              <button type="button" className="occ4-chip" disabled={(!future.length && !linkedCv && (!resource || resourceDirty)) || busy || loadFailed || !!editor} onClick={() => void requestRestore({ direction: "redo" })}>Redo</button>
              <button type="button" className="occ4-chip" disabled={busy || loadFailed || !!editor} aria-pressed={!!shownComparison} onClick={() => void toggleComparison()}>{shownComparison ? "Back to CV" : "Compare"}</button>
              <button type="button" className="occ4-chip" disabled={busy || loadFailed || !!editor} onClick={() => void runSave()}>Save as new version</button>
            </div>
          )}
          <div className="occ4-pv-scroll">
            {shownComparison ? (
              <section className="occ4-pv-compare" aria-label="Compare changes">
                <b>{shownComparison.title}</b>
                <ComparisonBody diff={shownComparison.diff} status={shownComparison.status} />
              </section>
            ) : !draft ? (
              <p className="occ4-pv-empty">Bring a CV (PDF or DOCX) to see your working draft here.</p>
            ) : editMode ? (
              <Occ4Editor key={editOpenSeq} cv={draft} onEdit={handleInlineEdit} />
            ) : DraftTemplate ? (
              <div className="occ4-pv-page paper"><ReadOnlyCvPreview><DraftTemplate cv={draft} /></ReadOnlyCvPreview></div>
            ) : null}
          </div>
        </aside>
  ) : null;

  return (
    <LiveDraft.Provider value={draft}><DraftSaved.Provider value={linkedCv}>
    <V4CopilotFrame panel={panel} compact={compact} modal={modal} drawerOpen={drawerOpen} onCloseDrawer={closeNav}>
      <div className={`occ4-v4body${previewOpen ? " with-preview" : ""}`}>
        {activeDeleted ? <div className="occ4-main"><p role="alert">This conversation was deleted in another session.</p></div> : <>{mainEl}{paperEl}{previewEl}</>}
      </div>
    </V4CopilotFrame>
    </DraftSaved.Provider></LiveDraft.Provider>
  );
}


function documentChip(kind: AttachmentKind, ready: boolean) {
  const noun = kind === "cv" ? "CV" : "job description";
  return {
    label: ready ? (kind === "cv" ? "CV" : "Job") : (kind === "cv" ? "Add CV" : "Add job"),
    name: ready ? `${kind === "cv" ? "CV" : "Job description"} attached` : `No ${noun}. Add one.`,
  };
}

function DocumentStatus({ cvReady, roleReady, disabled, onOpen, preview = false }: {
  cvReady: boolean;
  roleReady: boolean;
  disabled: boolean;
  onOpen: (kind: AttachmentKind) => void;
  preview?: boolean;
}) {
  return (
    <div className={`occ4-ctx${preview ? " occ4-ctx--preview" : ""}`} role="group" aria-label="Attached documents">
      {(["cv", "job"] as const).map(kind => {
        const ready = kind === "cv" ? cvReady : roleReady;
        const chip = documentChip(kind, ready);
        return (
          <button key={kind} type="button" className={`occ4-ctx-item${ready ? " on" : ""}`} disabled={disabled}
            aria-label={chip.name} title={chip.name} onClick={() => onOpen(kind)}>
            <i aria-hidden />
            {chip.label}
          </button>
        );
      })}
    </div>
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
function renderStudioHandoff(view: "target" | "edit", replaceCv: boolean, copyTemporaryJob: boolean, saveDraft: boolean, switchJob: boolean, switchBenchmark: boolean, onConfirm: () => void): ReactNode {
  const where = view === "target" ? "the full simulation" : "the editor";
  return (
    <CopilotCard
      title="Open in Studio?"
      icon={<Spark />}
      footer={<Button variant="primary" size="sm" onClick={onConfirm}>{replaceCv || switchJob || switchBenchmark ? "Switch & open" : copyTemporaryJob ? "Copy & open" : "Save & open"} {where}</Button>}
    >
      {replaceCv && <p className="occ4-advice-summary" style={{ margin: 0 }}>
        A different CV or draft is open in Studio. Your other saved CVs are not overwritten.
      </p>}
      {saveDraft && <p className="occ4-advice-summary" style={{ margin: 0 }}>
        Opening {where} saves this unsaved draft as a new private CV in your library.
      </p>}
      {switchJob && <p className="occ4-advice-summary" style={{ margin: 0 }}>Studio has a different job description or application selected. Opening the simulation replaces its local job context; the saved workspace job is unchanged.</p>}
      {switchBenchmark && <p className="occ4-advice-summary" style={{ margin: 0 }}>Studio has another simulation. Opening this benchmark replaces the active simulation; no new run is charged.</p>}
      {copyTemporaryJob && <p className="occ4-advice-summary" style={{ margin: 0 }}>
        This job description is temporary in Copilot. Opening Studio copies it into Studio&rsquo;s saved settings on this device.
        Continue only if you want to keep it there.
      </p>}
    </CopilotCard>
  );
}

function renderSimulate(result: MatchResult, onStudio?: () => void, onFull?: () => void, onReuse?: () => void): ReactNode {
  const gaps = result.unverifiedTerms;
  return (
    <CopilotCard
      title="Simulate the gap"
      icon={<Spark />}
      tag={`${result.coverage}% covered`}
      footer={<div className="occ4-chiprow">
        {onFull && <Button variant="primary" size="sm" onClick={onFull}>Run full simulation</Button>}
        {onReuse && <Button variant="ghost" size="sm" onClick={onReuse}>Use Studio benchmark</Button>}
        {onStudio && <Button variant="ghost" size="sm" onClick={onStudio}>See the full simulation in Studio →</Button>}
      </div>}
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
      {onFull && <p className="occ4-disclaimer">Full simulation uses your plan allowance. Reusing the matching Studio benchmark does not start another run.</p>}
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
        {bullets === 1 ? "" : "s"}, {skills} skill{skills === 1 ? "" : "s"}.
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
  if (cvDeleted) return job
    ? "I restored the job description. The saved CV was deleted. Choose a different CV to continue."
    : "The saved CV was deleted. Choose a different CV to continue.";
  if (cv && job) return `Here's your saved conversation. I've brought back “${title}” and the job description, so you can carry on.`;
  if (cv) return `Here's your saved conversation, with “${title}” as your working CV.`;
  if (job) return "Here's your saved conversation, with its job description.";
  return "Here's your saved conversation.";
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
        <Link className="occ4-pv-toggle" href={V4_COMPARE_HREF}>Compare plans</Link>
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
      <div className="occ4-rec-apply"><Link className="occ4-pv-toggle" href={V4_COMPARE_HREF}>Compare plans</Link></div>
    </CopilotCard>
  );
}

function renderFullBenchmark(cv: CVData, ideal: CVData, jd: string, openStudio: () => void, rewrite: (tone: ToneLabel) => void, report: () => void): ReactNode {
  const match = targetMatch(cv, ideal, jd);
  const skills = rankMissingSkills(cv, ideal, jd);
  const sections = rankMissingSections(cv, ideal, jd);
  return (
    <CopilotCard title="Full simulation benchmark" icon={<Spark />} footer={<div className="occ4-chiprow">
      <Button variant="ghost" size="sm" onClick={report}>Gap report (PDF)</Button>
      <Button variant="primary" size="sm" onClick={openStudio}>Open benchmark in Studio</Button>
    </div>}>
      <div className="occ4-cov"><MatchRing value={match.score} tone="gold" size={96} label="match" />
        <p>Compared with a synthetic ideal candidate for {ideal.basics.title || "this role"}.</p></div>
      <div className="occ4-terms">{match.metrics.map(metric => <div key={metric.key}><b>{metric.label}</b> {metric.score}% <small>{metric.hint}</small></div>)}</div>
      <div className="occ4-terms"><b>Highest-impact gaps</b>
        {!skills.length && !sections.length ? <p>No gaps found against this benchmark.</p> : <ul>
          {skills.map(item => <li key={item.skill}>{item.skill}{item.impact > 0 ? ` (+${item.impact} pts)` : ""}</li>)}
          {sections.map(item => <li key={item.key}>{SECTION_LABELS[item.key]} section{item.impact > 0 ? ` (+${item.impact} pts)` : ""}</li>)}
        </ul>}
      </div>
      <div className="occ4-terms"><b>Preview tone rewrite</b>
        <div className="occ4-chiprow" role="group" aria-label="Preview tone rewrite">
          {(["Executive", "Technical", "Balanced"] as const).map(tone => <button key={tone} type="button" className="occ4-chip" aria-label={`Preview ${tone} rewrite`} onClick={() => rewrite(tone)}>{tone}</button>)}
        </div>
      </div>
      <p className="occ4-disclaimer">Orire guidance, not an employer or ATS assessment or hiring probability. The benchmark is synthetic; add only evidence from your own experience. Your CV has not changed. This interactive benchmark stays in this open workspace; it is not restored from chat history.</p>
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

function renderSaved(title: string, linked: boolean): ReactNode {
  return (
    <CopilotCard title="Saved to your library" icon={<Spark />} tag="done">
      <p className="occ4-advice-summary">
        Saved <b>{title}</b> as a new private version. {linked
          ? "This chat is still working on your active CV, so new edits go there, not to the copy."
          : "Your active CV is untouched — open it from your library and export to PDF or DOCX."}
      </p>
      <div className="occ4-rec-apply"><Link className="occ4-pv-toggle" href={V4_LIBRARY_HREF}>Open library</Link></div>
    </CopilotCard>
  );
}
