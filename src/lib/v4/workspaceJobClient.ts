"use client";

import { currentScope } from "./cvResourceClient";
import { fetchForActor } from "@/shared/requestActor";
import { getStorageScopeState, type StorageScopeState } from "@/lib/store/applyStorageScope";
import type { WorkspaceApplication, WorkspaceJob, WorkspaceJobContent, WorkspaceJobRef, WorkspaceJobResult } from "@/modules/applications/contracts";

const endpoint = "/api/v4/workspace-job";
export type WorkspaceJobView = { job: WorkspaceJob | null; applications: WorkspaceApplication[] };
export async function fetchWorkspaceJob(scope: StorageScopeState): Promise<WorkspaceJobView> {
  if (!currentScope(scope)) throw new Error("Account changed");
  const response = await fetchForActor(scope.userId, endpoint, { cache: "no-store" });
  if (!response.ok || !currentScope(scope)) throw new Error("Could not load workspace job");
  const result = await response.json();
  if (!currentScope(scope)) throw new Error("Account changed");
  return result;
}
export async function writeWorkspaceJob(scope: StorageScopeState, expected: WorkspaceJobRef | null, content: WorkspaceJobContent): Promise<WorkspaceJobResult> {
  if (!currentScope(scope) || !scope.userId) throw new Error("Account changed");
  const response = await fetch(endpoint, { method: "PUT", cache: "no-store", headers: { "Content-Type": "application/json", "X-Orire-Actor": scope.userId },
    body: JSON.stringify({ expected: expected && { id: expected.id, updatedAt: expected.updatedAt }, content }) });
  if (!currentScope(scope) || (!response.ok && response.status !== 409 && response.status !== 404)) throw new Error("Could not save workspace job");
  return response.json();
}
// Same-tab invalidation. The server remains the source of truth; no private
// payloads are passed through events, localStorage or other accounts.
const listeners = new Set<() => void>();
export function workspaceJobChanged() {
  if (!getStorageScopeState().ready) return;
  for (const listener of listeners) listener();
}
export function subscribeWorkspaceJob(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
