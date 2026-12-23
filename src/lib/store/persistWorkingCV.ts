"use client";

import { saveWorkingCV } from "@/app/actions/cv";
import { useCVStore } from "@/lib/store/cvStore";
import { useSyncStore } from "@/lib/store/syncStore";

/**
 * Write the working CV to the exact cloud document the editor loaded. The one save path for
 * autosave (CloudSync) and the explicit Save button, so both follow the same conflict rules.
 * `current` reports whether the account that started the save is still the one signed in.
 */
export async function persistWorkingCV(actorId: string, current: () => boolean): Promise<boolean> {
  const { setStatus } = useSyncStore.getState();
  const { cv, activeTemplate, baseline, cloudBinding: expected } = useCVStore.getState();
  // Undefined means the server version is unknown; never guess at an empty cloud.
  if (expected === undefined) { setStatus("error"); return false; }
  setStatus("saving");
  try {
    const res = await saveWorkingCV({ data: cv, template: activeTemplate, baseline, expected }, actorId);
    if (!current()) return false;
    if (!res.ok || useCVStore.getState().cloudBinding !== expected) { setStatus("error"); return false; }
    useCVStore.setState({ cloudBinding: { id: res.id, updatedAt: res.updatedAt } });
    useSyncStore.setState({ status: "saved", saved: { cv, activeTemplate, baseline } });
    return true;
  } catch {
    if (current()) setStatus("error");
    return false;
  }
}

/** Whether the editor holds exactly what was last written, so there is nothing to save. */
export function workingCVIsSaved(): boolean {
  const { saved } = useSyncStore.getState();
  const now = useCVStore.getState();
  return !!saved && saved.cv === now.cv && saved.activeTemplate === now.activeTemplate && saved.baseline === now.baseline;
}
