import type { CVData } from "@/lib/cv/schema";
import { useCVStore } from "@/lib/store/cvStore";
import { useTargetStore } from "@/lib/store/targetStore";
import { getStorageScopeState, type StorageScopeState } from "@/lib/store/applyStorageScope";
import { sameWorkspaceJobRef } from "@/modules/applications/contracts";
import { currentScope } from "./cvResourceClient";

/** The account, CV and job that a Studio result was made for. */
export interface StudioContext {
  before: CVData;
  target: ReturnType<typeof useTargetStore.getState>;
  scope: StorageScopeState;
}

export const studioContext = (): StudioContext => ({
  before: useCVStore.getState().cv, target: useTargetStore.getState(), scope: getStorageScopeState(),
});

/** Whether a result still belongs to the open CV and job. A different template does not matter. */
export function contextMatches({ before, target, scope }: StudioContext): boolean {
  const now = useTargetStore.getState();
  return currentScope(scope) && useCVStore.getState().cv === before && now.jd === target.jd &&
    sameWorkspaceJobRef(now.workspaceJobRef, target.workspaceJobRef) && now.jobApplicationId === target.jobApplicationId;
}

/** The same check for rendering: re-evaluates whenever the CV or the job changes. */
export function useContextMatches(context: StudioContext | null): boolean {
  useCVStore(s => s.cv);
  useTargetStore(s => s.jd);
  useTargetStore(s => s.workspaceJobRef);
  useTargetStore(s => s.jobApplicationId);
  return !!context && contextMatches(context);
}
