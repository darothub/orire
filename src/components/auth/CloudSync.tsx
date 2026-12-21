"use client";

import { useEffect, useRef } from "react";
import { useSession } from "next-auth/react";
import { useCVStore } from "@/lib/store/cvStore";
import { useLibraryStore } from "@/lib/store/libraryStore";
import { usePlanStore } from "@/lib/store/planStore";
import { useUsageStore } from "@/lib/store/usageStore";
import { useSyncStore } from "@/lib/store/syncStore";
import { useFlowStore } from "@/lib/store/flowStore";
import { useFactStore } from "@/lib/store/factStore";
import { loadFactLedger, saveFactLedger } from "@/app/actions/facts";
import { loadWorkingCV, saveWorkingCV } from "@/app/actions/cv";
import { readEntitlement } from "@/app/actions/refine";
import { useStorageScope } from "@/components/auth/StorageScope";
import { useTargetStore } from "@/lib/store/targetStore";
import { getStorageScopeState } from "@/lib/store/applyStorageScope";

/**
 * Bridges the local CV (Zustand + localStorage) with the signed-in user's cloud
 * copy. Renders nothing.
 *  - On first authentication: adopt the server copy if one exists.
 *    Never auto-create a cloud document from whatever happens to be in local
 *    memory — that is how Account B inherited Account A's CV on shared
 *    browsers. First real edit while signed in still autosaves.
 *  - While signed in: debounce-save edits to the server, with a status
 *    indicator + one retry.
 *  - On sign-out: clear local CV / history / flow once storage is on the anon
 *    key (deferred wipe).
 *
 * Waits for StorageScope so adopt/migrate always run against the bucket for
 * the current user id (never a previous account's localStorage key).
 */
export function CloudSync() {
  const { data, status } = useSession();
  const sessionUserId = data?.user?.id ?? null;
  const scope = useStorageScope();
  const scopeReady =
    scope.ready &&
    ((status === "authenticated" && !!sessionUserId && scope.userId === sessionUserId) ||
      (status === "unauthenticated" && scope.userId === null));

  const hydratedFor = useRef<string | null>(null);
  const migratedFor = useRef<string | null>(null);
  const savesReady = useRef(false);
  const pendingEdit = useRef(false);
  const schedulePendingSave = useRef<(() => void) | null>(null);
  const prevStatus = useRef<typeof status | null>(null);
  const pendingWipe = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Adopt cloud working CV once per user id (after storage is bound).
  // No local→cloud seed on empty accounts.
  useEffect(() => {
    if (status !== "authenticated" || !scopeReady || !sessionUserId) return;
    if (hydratedFor.current === sessionUserId) return;
    hydratedFor.current = sessionUserId;
    savesReady.current = false;
    let cancelled = false;
    (async () => {
      useCVStore.setState({ cloudBinding: undefined });
      try {
        const remote = await loadWorkingCV(sessionUserId);
        if (cancelled) return;
        if (remote) {
          useCVStore.getState().hydrateFromCloud({
            cv: remote.data,
            template: remote.template,
            baseline: remote.baseline,
            binding: { id: remote.id, updatedAt: remote.updatedAt },
          });
        } else {
          useCVStore.setState({ cloudBinding: null });
        }
        // Empty cloud: leave whatever StorageScope put in the bucket (sample
        // after account switch, or a true first-time guest draft). Autosave
        // creates the first Document on the next real edit.
      } catch {
        // Fail closed on an unknown server version; never infer an empty cloud.
        useSyncStore.getState().setStatus("error");
      } finally {
        if (!cancelled) {
          savesReady.current = true;
          // A user may edit before the initial cloud read completes. Do not
          // silently drop that edit: the subscription queues it for saving.
          if (pendingEdit.current) {
            pendingEdit.current = false;
            schedulePendingSave.current?.();
          }
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [status, scopeReady, sessionUserId, scope.generation]);

  // Library: migrate only leftover *local* versions (guest first-run), else
  // refresh from cloud. After StorageScope wipe/reset, versions are empty so
  // this is a pure refresh for account B.
  useEffect(() => {
    if (status !== "authenticated" || !scopeReady || !sessionUserId) return;
    if (migratedFor.current === sessionUserId) return;
    migratedFor.current = sessionUserId;
    void useLibraryStore.getState().migrateLocalToCloud(sessionUserId);
  }, [status, scopeReady, sessionUserId, scope.generation]);

  // Deferred sign-out wipe (scope often lags status by a tick).
  useEffect(() => {
    const was = prevStatus.current;
    prevStatus.current = status;

    if (status === "authenticated") {
      pendingWipe.current = false;
      return;
    }

    if (status !== "unauthenticated") return;

    hydratedFor.current = null;
    migratedFor.current = null;
    savesReady.current = false;
    usePlanStore.getState().clearServer();
    useUsageStore.getState().setSummary(null);

    if (was === "authenticated") pendingWipe.current = true;

    if (pendingWipe.current && scopeReady && scope.userId === null) {
      pendingWipe.current = false;
      useCVStore.getState().reset();
      useLibraryStore.getState().clear();
      useTargetStore.getState().clearTarget();
      useFlowStore.getState().resetFlow();
      useFactStore.getState().reset();
      useSyncStore.getState().setStatus("idle");
    }
  }, [status, scopeReady, scope.generation, scope.userId]);

  useEffect(() => {
    if (status !== "authenticated" || !scopeReady) return;
    let cancelled = false;
    (async () => {
      const ent = await readEntitlement(sessionUserId ?? undefined);
      if (cancelled || !ent) return;
      usePlanStore.getState().syncFromServer({ plan: ent.plan, usedThisMonth: ent.usedThisMonth });
      if (sessionUserId) void useUsageStore.getState().refresh(sessionUserId);
    })();
    return () => {
      cancelled = true;
    };
  }, [status, scopeReady, sessionUserId, scope.generation]);

  useEffect(() => {
    if (status !== "authenticated" || !scopeReady || !sessionUserId) return;

    let cancelled = false;
    let inFlight = false;
    let queued = false;
    const current = () => {
      const now = getStorageScopeState();
      return !cancelled && now.ready && now.userId === sessionUserId && now.generation === scope.generation;
    };
    const runSave = async () => {
      if (!current()) return;
      if (inFlight) { queued = true; return; }
      // An approved linked Copilot edit owns the same active revision until it resolves.
      if (useSyncStore.getState().status === "saving") { scheduleSave(); return; }
      const st = useCVStore.getState();
      if (st.cloudBinding === undefined) { useSyncStore.getState().setStatus("error"); return; }
      const expected = st.cloudBinding;
      const snapshot = { data: st.cv, template: st.activeTemplate, baseline: st.baseline, expected };
      inFlight = true;
      useSyncStore.getState().setStatus("saving");
      try {
        const res = await saveWorkingCV(snapshot, sessionUserId);
        if (!current()) return;
        if (useCVStore.getState().cloudBinding !== expected) { useSyncStore.getState().setStatus("error"); return; }
        if (res.ok) {
          useCVStore.setState({ cloudBinding: { id: res.id, updatedAt: res.updatedAt } });
          useSyncStore.getState().setStatus("saved");
        } else {
          // A conflict must never be retried against a freshly loaded target.
          useSyncStore.getState().setStatus("error");
          queued = false;
        }
      } catch {
        if (current()) useSyncStore.getState().setStatus("error");
        queued = false;
      } finally {
        inFlight = false;
        if (queued && current()) { queued = false; scheduleSave(); }
      }
    };
    const scheduleSave = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void runSave(), 1500);
    };
    schedulePendingSave.current = scheduleSave;
    const unsub = useCVStore.subscribe((s, prev) => {
      if (s.cloudBinding !== prev.cloudBinding && (s.cv !== prev.cv || s.activeTemplate !== prev.activeTemplate || s.baseline !== prev.baseline)) {
        if (timer.current) clearTimeout(timer.current);
        queued = false;
        return;
      }
      if (s.cv === prev.cv && s.activeTemplate === prev.activeTemplate && s.baseline === prev.baseline) {
        return;
      }
      // Never autosave the untouched demo persona into a new account.
      if (!s.started) return;
      if (!savesReady.current) {
        pendingEdit.current = true;
        return;
      }
      scheduleSave();
    });
    return () => {
      cancelled = true;
      unsub();
      schedulePendingSave.current = null;
      pendingEdit.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [status, scopeReady, sessionUserId, scope.generation]);

  // Tailor fact ledger: merge the cloud copy in once per user, then save edits.
  useEffect(() => {
    if (status !== "authenticated" || !scopeReady || !sessionUserId) return;
    let cancelled = false;
    let factTimer: ReturnType<typeof setTimeout> | null = null;
    const current = () => {
      const now = getStorageScopeState();
      return !cancelled && now.ready && now.userId === sessionUserId && now.generation === scope.generation;
    };
    const pushFacts = () => { if (current()) void saveFactLedger(useFactStore.getState().facts, sessionUserId); };
    const unsub = useFactStore.subscribe((s, prev) => {
      if (s.rev === prev.rev) return;
      if (factTimer) clearTimeout(factTimer);
      factTimer = setTimeout(pushFacts, 1500);
    });
    void (async () => {
      const remote = await loadFactLedger(sessionUserId).catch(() => null);
      if (!current() || !remote) return;
      useFactStore.getState().adopt(remote);
      if (useFactStore.getState().facts.length > remote.length) pushFacts();
    })();
    return () => {
      cancelled = true;
      unsub();
      if (factTimer) clearTimeout(factTimer);
    };
  }, [status, scopeReady, sessionUserId, scope.generation]);

  return null;
}
