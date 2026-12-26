"use client";

import { createVersion } from "@/app/actions/library";
import { getStorageScopeState } from "@/lib/store/applyStorageScope";
import { useCVStore } from "@/lib/store/cvStore";
import { useLibraryStore } from "@/lib/store/libraryStore";
import { persistWorkingCV } from "@/lib/store/persistWorkingCV";
import { useSyncStore } from "@/lib/store/syncStore";
import { dropEmptyEntries, newBuilderCv } from "./cvBuilder";
import { adoptStudioResource, currentScope, fetchCvResource, studioMatches } from "./cvResourceClient";

const SAVE_WAIT_MS = 15_000;

/** Resolve once no other save is running; false if one is still running after the wait. */
function saveIdle(): Promise<boolean> {
  if (useSyncStore.getState().status !== "saving") return Promise.resolve(true);
  return new Promise((resolve) => {
    const finish = (idle: boolean) => { clearTimeout(timer); unsubscribe(); resolve(idle); };
    const timer = setTimeout(() => finish(false), SAVE_WAIT_MS);
    const unsubscribe = useSyncStore.subscribe((s) => { if (s.status !== "saving") finish(true); });
  });
}

/** Save the working CV now instead of waiting for autosave. True only once the server confirms. */
export async function saveWorkingNow(): Promise<boolean> {
  const scope = getStorageScopeState();
  if (!scope.userId || !(await saveIdle()) || !currentScope(scope)) return false;
  return persistWorkingCV(scope.userId, () => currentScope(scope));
}

/**
 * Save what is open in Studio after a failed save. A newer revision of the same CV is replaced (its
 * content stays in revision history). If another CV became active meanwhile, this one is saved as its own version.
 */
export async function keepStudioVersion(): Promise<boolean> {
  const scope = getStorageScopeState();
  if (!scope.userId || !(await saveIdle()) || !currentScope(scope)) return false;
  try {
    const remote = await fetchCvResource();
    if (!currentScope(scope)) return false;
    const { cv, activeTemplate, baseline, cloudBinding } = useCVStore.getState();
    if (remote && remote.id !== cloudBinding?.id) {
      const person = cv.basics.fullName.trim();
      const id = await useLibraryStore.getState().saveVersion({ name: person ? `${person} · CV` : "Untitled version", company: "", person, template: activeTemplate, cv, baseline });
      if (!id || !currentScope(scope) || useCVStore.getState().cloudBinding?.id !== id) return false;
      useSyncStore.setState({ status: "saved", saved: { cv, activeTemplate, baseline } });
      return true;
    }
    useCVStore.setState({ cloudBinding: remote && { id: remote.id, updatedAt: remote.updatedAt } });
    return await persistWorkingCV(scope.userId, () => currentScope(scope));
  } catch {
    return false;
  }
}

/** Drop unsaved Studio changes and open the CV as it is in the cloud. */
export async function loadSavedVersion(): Promise<boolean> {
  const scope = getStorageScopeState();
  if (!scope.userId || !(await saveIdle()) || !currentScope(scope)) return false;
  try {
    const remote = await fetchCvResource();
    if (!remote || !currentScope(scope)) return false;
    adoptStudioResource(remote);
    return true;
  } catch {
    return false;
  }
}

/** Make a saved version the working CV. False leaves the current one in place. */
export async function openSavedVersion(id: string): Promise<boolean> {
  await useLibraryStore.getState().refreshFromCloud();
  await useLibraryStore.getState().activate(id);
  return useCVStore.getState().cloudBinding?.id === id;
}

export type StartCvResult = "started" | "current-unsaved" | "not-created" | "not-opened";

/**
 * Start a CV from scratch as its own library version and open it.
 *
 * Autosave always writes to the active document, so blanking the editor in place would overwrite
 * the user's existing CV. The current CV is therefore confirmed saved first, and only then does the
 * editor move to the new, separate document.
 */
export async function startNewCv(title: string): Promise<StartCvResult> {
  const scope = getStorageScopeState();
  if (!scope.userId) return "not-created";
  try {
    const snapshot = useCVStore.getState();
    const remote = await fetchCvResource();
    if (!studioMatches(snapshot, remote) && !(await saveWorkingNow())) return "current-unsaved";
  } catch {
    return "current-unsaved";
  }
  let id: string;
  try {
    const created = await createVersion({
      title, template: useCVStore.getState().activeTemplate, data: newBuilderCv(), baseline: null, makeActive: false,
    }, scope.userId);
    if (!created.ok || !currentScope(scope)) return "not-created";
    id = created.id;
  } catch {
    return "not-created";
  }
  try {
    if (!(await openSavedVersion(id))) return "not-opened";
    const { cv, activeTemplate, baseline } = useCVStore.getState();
    useSyncStore.setState({ status: "saved", saved: { cv, activeTemplate, baseline } });
    return "started";
  } catch {
    return "not-opened";
  }
}

/** Drop rows that were added but never filled in. */
export function tidyWorkingCv() {
  const { cv } = useCVStore.getState();
  const tidy = dropEmptyEntries(cv);
  if (tidy !== cv) useCVStore.setState({ cv: tidy });
}
