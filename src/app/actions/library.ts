"use server";

import { auth } from "@/lib/auth/auth";
import { requireVerifiedAction } from "@/lib/auth/guard";
import type { CVData } from "@/lib/cv/schema";
import { documents } from "@/composition/documents";
import { publishing } from "@/composition/publishing";

/**
 * Server actions for the cloud-backed CV version library (Story 2). Each
 * version is a `Document` row; the user's `activeDocumentId` points at the one
 * open in the editor (the autosave target — see actions/cv.ts). All mutations
 * are ownership-scoped (`where: { id, userId }`), so a client can never read or
 * change another user's rows.
 */

export interface LibraryVersion {
  id: string;
  title: string;
  company: string | null;
  template: string;
  data: CVData;
  baseline: CVData | null;
  lastExportedAt: string | null;
  /** Public share token when the version is shared; null = private. */
  shareToken: string | null;
  createdAt: string;
  updatedAt: string;
}

async function requireUserId(): Promise<string | null> {
  const session = await auth();
  return session?.user?.id ?? null;
}

/** List every saved version for the user, newest-updated first, plus the active id. */
export async function listVersions(expectedActorId?: string): Promise<{ versions: LibraryVersion[]; activeId: string | null }> {
  const userId = await requireUserId();
  if (!userId || (expectedActorId !== undefined && expectedActorId !== userId)) return { versions: [], activeId: null };

  return documents.listLibrary(userId);
}

/** Create a new version. Becomes the active version unless `makeActive` is false. */
export async function createVersion(input: {
  title: string;
  company?: string | null;
  template: string;
  data: CVData;
  baseline: CVData | null;
  exported?: boolean;
  makeActive?: boolean;
}, expectedActorId?: string): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  const gate = await requireVerifiedAction("save a library version");
  if (!gate.ok) return { ok: false, reason: gate.reason };
  if (expectedActorId !== undefined && expectedActorId !== gate.userId) return { ok: false, reason: "account-changed" };
  return { ok: true, id: await documents.createLibraryVersion(gate.userId, input) };
}

/** Rename / re-file a version (metadata only). */
export async function updateVersionMeta(
  id: string,
  patch: { title?: string; company?: string | null },
): Promise<{ ok: boolean }> {
  const gate = await requireVerifiedAction("update a library version");
  if (!gate.ok) return { ok: false };
  return { ok: await documents.updateLibraryMetadata(gate.userId, id, patch) };
}

/** Duplicate a version as a new "(copy)". Does not change the active pointer. */
export async function duplicateVersion(id: string): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  const gate = await requireVerifiedAction("duplicate a library version");
  if (!gate.ok) return { ok: false, reason: gate.reason };
  const copyId = await documents.duplicateLibraryVersion(gate.userId, id);
  return copyId ? { ok: true, id: copyId } : { ok: false, reason: "not-found" };
}

/** Delete a version. If it was active, repoint to the most-recent remaining row. */
export async function deleteVersion(id: string): Promise<{ ok: boolean; activeId: string | null }> {
  const gate = await requireVerifiedAction("delete a library version");
  if (!gate.ok) return { ok: false, activeId: null };
  return documents.deleteLibraryVersion(gate.userId, id);
}

/** Set which version is active (the editor / autosave target). */
export async function setActiveVersion(id: string): Promise<{ ok: boolean }> {
  const gate = await requireVerifiedAction("switch library version");
  if (!gate.ok) return { ok: false };
  return { ok: await documents.activateLibraryVersion(gate.userId, id) };
}

/** Mark a version as exported just now (called from the export flow). */
export async function markVersionExported(id: string): Promise<{ ok: boolean }> {
  const gate = await requireVerifiedAction("mark a version exported");
  if (!gate.ok) return { ok: false };
  return publishing.stampExport(gate.userId, id);
}

/**
 * Turn on (or reuse) the public share link for a version. Opt-in and
 * ownership-scoped; returns the token so the client can build the URL.
 */
export async function shareVersion(id: string): Promise<{ ok: true; token: string } | { ok: false; reason: string }> {
  const gate = await requireVerifiedAction("share a library version");
  if (!gate.ok) return { ok: false, reason: gate.reason };
  return publishing.enableShare(gate.userId, id);
}

/** Revoke the public share link for a version (link stops working immediately). */
export async function unshareVersion(id: string): Promise<{ ok: boolean }> {
  const gate = await requireVerifiedAction("unshare a library version");
  if (!gate.ok) return { ok: false };
  return publishing.revokeShare(gate.userId, id);
}
