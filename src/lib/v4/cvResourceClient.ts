"use client";

import type { CvEdit } from "./structuredCvEdit";
import { getStorageScopeState, type StorageScopeState } from "@/lib/store/applyStorageScope";
import { fetchForActor } from "@/shared/requestActor";
import { useCVStore } from "@/lib/store/cvStore";
import { useLibraryStore } from "@/lib/store/libraryStore";
import { useSyncStore } from "@/lib/store/syncStore";
import { isCvContent, sameCvContent, sameResourceRef, type CvContent, type CvResource, type CvResourceRef, type CvResourceResult, type RestoreDirection, type RevisionPreview, type RevisionPreviewResult } from "./cvResource";

const endpoint = "/api/v4/cv-resources";
export function currentScope(scope: StorageScopeState): boolean {
  const now = getStorageScopeState();
  return scope.ready && !!scope.userId && now.ready && now.userId === scope.userId && now.generation === scope.generation;
}
export async function fetchCvResource(id?: string): Promise<CvResource | null> {
  const scope = getStorageScopeState();
  if (!currentScope(scope)) throw new Error("Account changed.");
  const response = await fetchForActor(scope.userId, id ? endpoint + "?id=" + encodeURIComponent(id) : endpoint, { cache: "no-store" });
  if (!currentScope(scope)) throw new Error("Account changed.");
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Could not read the CV resource.");
  const result = await response.json();
  if (!currentScope(scope)) throw new Error("Account changed.");
  return result.resource;
}
async function write(method: string, body: object, url = endpoint): Promise<CvResourceResult> {
  const scope = getStorageScopeState();
  if (!currentScope(scope) || !scope.userId) throw new Error("Account changed.");
  const response = await fetch(url, { method, headers: { "Content-Type": "application/json", "X-Orire-Actor": scope.userId }, body: JSON.stringify(body), cache: "no-store" });
  if (!response.ok && response.status !== 404 && response.status !== 409) throw new Error("Could not save the CV resource.");
  return response.json();
}
const ref = (value: CvResourceRef | null) => value && ({ id: value.id, updatedAt: value.updatedAt });
export const createResource = (content: CvContent, title: string, activate?: { expectedActive: CvResourceRef | null }) =>
  write("POST", { content, title, ...(activate ? { activate: true, expectedActive: ref(activate.expectedActive) } : {}) });
export const updateResource = (expected: CvResourceRef, content: CvContent, conversationId?: string) =>
  write("PATCH", { expected: { id: expected.id, updatedAt: expected.updatedAt }, content, conversationId });
/** Persist an approved, single-target proposal against the exact document revision. */
export const applyScopedResourceEdit = (expected: CvResourceRef, edit: CvEdit, conversationId?: string) =>
  write("PATCH", { expected: ref(expected), edit, conversationId }, endpoint + "?scopedEdit=true");
export const commitStudioEdit = (expected: CvResourceRef | null, before: CvContent, after: CvContent, baseline: CvContent["data"] | null, conversationId?: string, edit?: CvEdit) =>
  write("PATCH", { expected: ref(expected), before, after, baseline, conversationId, edit }, endpoint + "?approvedEdit=true");
export const activateResource = (expected: CvResourceRef, expectedActive: CvResourceRef | null) =>
  write("PUT", { expected: ref(expected), expectedActive: ref(expectedActive) });

/** One saved change, for a chat's images. Null when that CV or its history is gone. */
export async function fetchSavedChange(id: string, savedAt: string): Promise<{ before: CvContent; after: CvContent } | null> {
  const scope = getStorageScopeState();
  if (!currentScope(scope)) throw new Error("Account changed.");
  const response = await fetchForActor(scope.userId, endpoint + "?" + new URLSearchParams({ id, history: "true", savedAt }), { cache: "no-store" });
  if (!currentScope(scope)) throw new Error("Account changed.");
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Could not read the saved change.");
  const { change } = await response.json();
  return isCvContent(change?.before) && isCvContent(change?.after) ? change : null;
}

export async function fetchRevisionPreview(expected: CvResourceRef, direction: RestoreDirection, linked: boolean): Promise<RevisionPreviewResult> {
  const scope = getStorageScopeState();
  if (!currentScope(scope)) throw new Error("Account changed.");
  const params = new URLSearchParams({ id: expected.id, version: expected.updatedAt, restore: direction, active: String(linked) });
  const response = await fetchForActor(scope.userId, endpoint + "?" + params, { cache: "no-store" });
  if (!currentScope(scope)) throw new Error("Account changed.");
  if (!response.ok && response.status !== 404 && response.status !== 409) throw new Error("Could not read the CV history.");
  return response.json();
}
export const restoreResource = (preview: RevisionPreview, linked: boolean, conversationId?: string) =>
  write("PATCH", { expected: ref(preview.expected), direction: preview.direction,
    targetRevisionId: preview.targetRevisionId, linked, conversationId }, endpoint + "?restore=true");

export type StudioSnapshot = ReturnType<typeof useCVStore.getState>;
export function studioUnchanged(snapshot: StudioSnapshot): boolean {
  const now = useCVStore.getState();
  return now.cv === snapshot.cv && now.activeTemplate === snapshot.activeTemplate &&
    now.baseline === snapshot.baseline && now.cloudBinding === snapshot.cloudBinding && now.started === snapshot.started;
}
/** An untouched editor with an empty binding can safely adopt a newly created resource. */
export function studioMatches(snapshot: StudioSnapshot, remote: CvResource | null): boolean {
  if (snapshot.cloudBinding === undefined) return false;
  if (!snapshot.started && snapshot.cloudBinding === null) return true;
  return !!remote && sameResourceRef(snapshot.cloudBinding, remote) &&
    sameCvContent({ data: snapshot.cv, template: snapshot.activeTemplate }, remote) &&
    (snapshot.baseline === null && remote.baseline === null || !!snapshot.baseline && !!remote.baseline &&
      sameCvContent({ data: snapshot.baseline, template: remote.template }, { data: remote.baseline, template: remote.template }));
}
/**
 * Open a resource that was just committed from `snapshot`. A template picked while it was saving is kept
 * and autosaves next. False means Studio's content changed meanwhile, so nothing was replaced.
 */
export function settleStudioResource(snapshot: StudioSnapshot, resource: CvResource): boolean {
  const { activeTemplate } = useCVStore.getState();
  if (!studioUnchanged({ ...snapshot, activeTemplate })) return false;
  adoptStudioResource(resource);
  if (activeTemplate !== snapshot.activeTemplate) useCVStore.setState({ activeTemplate });
  return true;
}
export function adoptStudioResource(resource: CvResource) {
  useCVStore.getState().hydrateFromCloud({
    cv: resource.data, template: resource.template, baseline: resource.baseline,
    binding: { id: resource.id, updatedAt: resource.updatedAt },
  });
  useSyncStore.getState().setStatus("saved");
  void useLibraryStore.getState().refreshFromCloud();
}
