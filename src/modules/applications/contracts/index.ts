/**
 * orire — OCC application tracking validation. Transcript-style: only the
 * fields the board needs (company, role, status, link, notes, optional linked
 * CV version id). No CV/JD content is stored.
 */

export const APPLICATION_STATUSES = ["saved", "applied", "interview", "offer"] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const APPLICATION_STATUS_LABELS: Record<ApplicationStatus, string> = {
  saved: "Saved",
  applied: "Applied",
  interview: "Interview",
  offer: "Offer",
};

export type OccApplicationInput = {
  company: string;
  role: string;
  status: ApplicationStatus;
  link: string | null;
  notes: string;
  documentId: string | null;
};

const isStatus = (v: unknown): v is ApplicationStatus =>
  typeof v === "string" && (APPLICATION_STATUSES as readonly string[]).includes(v);

export function validateApplicationInput(input: unknown): OccApplicationInput | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const x = input as Record<string, unknown>;
  const company = typeof x.company === "string" ? x.company.trim() : "";
  if (!company || company.length > 120) return null;
  return {
    company,
    role: typeof x.role === "string" ? x.role.trim().slice(0, 120) : "",
    status: isStatus(x.status) ? x.status : "saved",
    link: typeof x.link === "string" && x.link.trim() ? x.link.trim().slice(0, 500) : null,
    notes: typeof x.notes === "string" ? x.notes.slice(0, 2000) : "",
    documentId: typeof x.documentId === "string" && x.documentId.trim() ? x.documentId.trim().slice(0, 100) : null,
  };
}

export function validateApplicationStatus(v: unknown): ApplicationStatus | null {
  return isStatus(v) ? v : null;
}

/** Canonical, private and revision-checked current career target. */
export const WORKSPACE_JOB_MIN = 30;
export const WORKSPACE_JOB_MAX = 15000;
export type WorkspaceJobRef = { id: string; updatedAt: string };
export type WorkspaceJobContent = { description: string; applicationId: string | null };
export type WorkspaceJob = WorkspaceJobRef & WorkspaceJobContent;
export type WorkspaceJobResult =
  | { ok: true; job: WorkspaceJob }
  | { ok: false; reason: "conflict" | "application-not-found" };
export type WorkspaceApplication = {
  id: string; company: string; role: string; status: string; documentId: string | null;
};

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const id = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 100 && /^c[a-z0-9]+$/i.test(v);
export function isWorkspaceJobRef(v: unknown): v is WorkspaceJobRef {
  return record(v) && id(v.id) && typeof v.updatedAt === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v.updatedAt) && Number.isFinite(Date.parse(v.updatedAt));
}
export function normalizeWorkspaceJob(v: unknown): WorkspaceJobContent | null {
  if (!record(v) || typeof v.description !== "string" || v.description.length > WORKSPACE_JOB_MAX ||
      (v.applicationId !== null && !id(v.applicationId))) return null;
  const description = v.description.trim();
  if (description.length < WORKSPACE_JOB_MIN) return null;
  return { description, applicationId: v.applicationId };
}
export function sameWorkspaceJob(a: WorkspaceJobContent, b: WorkspaceJobContent): boolean {
  return a.description.trim() === b.description.trim() && a.applicationId === b.applicationId;
}
export function sameWorkspaceJobRef(a: WorkspaceJobRef | null, b: WorkspaceJobRef | null): boolean {
  return a === null && b === null || !!a && !!b && a.id === b.id && a.updatedAt === b.updatedAt;
}
