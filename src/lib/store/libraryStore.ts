"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { CVData } from "@/lib/cv/schema";
import { useCVStore } from "@/lib/store/cvStore";
import {
  listVersions,
  createVersion,
  updateVersionMeta,
  duplicateVersion,
  deleteVersion,
  setActiveVersion,
  markVersionExported,
  shareVersion,
  unshareVersion,
  type LibraryVersion,
} from "@/app/actions/library";

/**
 * orire — CV version library.
 *
 * Two backends behind one façade:
 *  - signed out → local snapshots in localStorage (Story 1);
 *  - signed in  → real `Document` rows via the server actions (Story 2). The
 *    `cloud` flag (set by CloudSync) routes every mutation; the store's
 *    `versions`/`activeId` remain the single render source in both modes, so
 *    the UI never branches on backend.
 *
 * The active version is the one open in the editor and the autosave target
 * (server pointer `User.activeDocumentId`). On activate we set that pointer
 * *before* loading the CV into the editor, so the debounced autosave can never
 * write the newly-loaded CV back to the previously-active row.
 */
export interface CvVersion {
  id: string;
  name: string;
  company: string;
  person: string;
  template: string;
  cv: CVData;
  baseline: CVData | null;
  createdAt: number;
  updatedAt: number;
  lastExportedAt?: number;
  /** Public share token when shared (cloud only); undefined = private. */
  shareToken?: string;
}

/** Fallback grouping label when no company was given. */
export const UNFILED = "Unfiled";

export interface SaveVersionInput {
  name: string;
  company: string;
  person: string;
  template: string;
  cv: CVData;
  baseline: CVData | null;
  exported?: boolean;
}

interface LibraryState {
  versions: CvVersion[];
  activeId: string | null;
  lastCompany: string;
  /** True when server-backed (signed in). */
  cloud: boolean;
  loading: boolean;

  /** Switch to cloud mode and load versions from the server. */
  refreshFromCloud: () => Promise<void>;
  /** Switch to local mode (keeps the in-memory/local versions). */
  goLocal: () => void;

  saveVersion: (input: SaveVersionInput) => Promise<string | null>;
  rename: (id: string, name: string) => Promise<void>;
  refile: (id: string, company: string) => Promise<void>;
  duplicate: (id: string) => Promise<string | null>;
  remove: (id: string) => Promise<void>;
  /** Load a version into the editor and make it the active/autosave target. */
  activate: (id: string) => Promise<void>;
  /** Called from the export flow: mark the active version exported, or file a
   *  new one when there's no active version yet. */
  recordExport: (input: SaveVersionInput) => Promise<void>;
  /** Create/reuse a public share link for a version (cloud only). Returns the token. */
  share: (id: string) => Promise<string | null>;
  /** Revoke a version's public share link (cloud only). */
  unshare: (id: string) => Promise<void>;
  /** Wipe in-memory state (sign-out). Never deletes server rows. */
  clear: () => void;

  /**
   * One-time result message from migrating this browser's anonymous versions
   * into the signed-in account (see `migrateLocalToCloud`). Null once there's
   * nothing to report, or after the user dismisses it.
   */
  migrationNote: string | null;
  /**
   * Called once, right when a session first becomes authenticated: moves any
   * versions saved anonymously in this browser into the account as real
   * `Document` rows, then enters cloud mode. Every created row passes
   * `makeActive: false` — the adopt/seed flow in CloudSync owns
   * `activeDocumentId`, and migrated rows must never contend with it. Local
   * versions aren't dropped from `localStorage` until the next persisted
   * write (see `partialize` below), but once cloud mode is entered that drop
   * is unavoidable, so migration is best-effort: it tries every version once,
   * then reports how many made it over via `migrationNote`.
   */
  migrateLocalToCloud: (expectedActorId?: string) => Promise<void>;
  dismissMigrationNote: () => void;
}

function uid(): string {
  return `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function fromServer(v: LibraryVersion): CvVersion {
  return {
    id: v.id,
    name: v.title,
    company: v.company ?? "",
    person: (v.data.basics.fullName ?? "").trim(),
    template: v.template,
    cv: v.data,
    baseline: v.baseline,
    createdAt: new Date(v.createdAt).getTime(),
    updatedAt: new Date(v.updatedAt).getTime(),
    lastExportedAt: v.lastExportedAt ? new Date(v.lastExportedAt).getTime() : undefined,
    shareToken: v.shareToken ?? undefined,
  };
}

let refreshSequence = 0;

/** Capture the account from the existing scoped persist key, without
 * importing the storage orchestrator (which itself owns this store). */
function libraryScope(): { actorId: string | undefined; current: () => boolean } {
  const name = useLibraryStore.persist?.getOptions().name;
  const encoded = name?.match(/^orire-library:u:(.+):v1$/)?.[1];
  let actorId: string | undefined;
  try { actorId = encoded ? decodeURIComponent(encoded) : undefined; } catch { actorId = undefined; }
  return { actorId, current: () => name === useLibraryStore.persist?.getOptions().name };
}

export const useLibraryStore = create<LibraryState>()(
  persist(
    (set, get) => ({
      versions: [],
      activeId: null,
      lastCompany: "",
      cloud: false,
      loading: false,
      migrationNote: null,

      refreshFromCloud: async () => {
        const token = ++refreshSequence;
        const scope = libraryScope();
        const current = () => token === refreshSequence && scope.current();
        set({ loading: true, cloud: true });
        try {
          const { versions, activeId } = await listVersions(scope.actorId);
          if (current()) set({ versions: versions.map(fromServer), activeId, loading: false });
        } catch {
          if (current()) set({ loading: false });
        }
      },

      goLocal: () => set({ cloud: false }),

      saveVersion: async (input) => {
        if (get().cloud) {
          const scope = libraryScope();
          const res = await createVersion({
            title: input.name,
            company: input.company,
            template: input.template,
            data: input.cv,
            baseline: input.baseline,
            exported: input.exported,
            makeActive: true,
          }, scope.actorId);
          if (!res.ok || !scope.current()) return null;
          set({ lastCompany: input.company.trim() || get().lastCompany });
          await get().refreshFromCloud();
          if (!scope.current()) return null;
          const saved = get().versions.find(v => v.id === res.id);
          if (saved && get().activeId === res.id) useCVStore.setState({ cloudBinding: { id: saved.id, updatedAt: new Date(saved.updatedAt).toISOString() } });
          return res.id;
        }
        const id = uid();
        const now = Date.now();
        const version: CvVersion = {
          id,
          name: input.name.trim() || input.cv.basics.fullName || "Untitled version",
          company: input.company.trim(),
          person: input.person.trim(),
          template: input.template,
          cv: input.cv,
          baseline: input.baseline,
          createdAt: now,
          updatedAt: now,
          ...(input.exported ? { lastExportedAt: now } : {}),
        };
        set((s) => ({
          versions: [version, ...s.versions].slice(0, 200),
          activeId: id,
          lastCompany: input.company.trim() || s.lastCompany,
        }));
        return id;
      },

      rename: async (id, name) => {
        if (get().cloud) {
          await updateVersionMeta(id, { title: name });
          await get().refreshFromCloud();
          return;
        }
        set((s) => ({
          versions: s.versions.map((v) =>
            v.id === id ? { ...v, name: name.trim() || v.name, updatedAt: Date.now() } : v,
          ),
        }));
      },

      refile: async (id, company) => {
        if (get().cloud) {
          await updateVersionMeta(id, { company });
          set({ lastCompany: company.trim() || get().lastCompany });
          await get().refreshFromCloud();
          return;
        }
        set((s) => ({
          versions: s.versions.map((v) =>
            v.id === id ? { ...v, company: company.trim(), updatedAt: Date.now() } : v,
          ),
          lastCompany: company.trim() || s.lastCompany,
        }));
      },

      duplicate: async (id) => {
        if (get().cloud) {
          const res = await duplicateVersion(id);
          if (!res.ok) return null;
          await get().refreshFromCloud();
          return res.id;
        }
        const src = get().versions.find((v) => v.id === id);
        if (!src) return null;
        const newId = uid();
        const now = Date.now();
        const copy: CvVersion = { ...src, id: newId, name: `${src.name} (copy)`, createdAt: now, updatedAt: now, lastExportedAt: undefined };
        set((s) => ({ versions: [copy, ...s.versions].slice(0, 200) }));
        return newId;
      },

      remove: async (id) => {
        if (get().cloud) {
          await deleteVersion(id);
          await get().refreshFromCloud();
          return;
        }
        set((s) => ({
          versions: s.versions.filter((v) => v.id !== id),
          activeId: s.activeId === id ? null : s.activeId,
        }));
      },

      activate: async (id) => {
        const scope = libraryScope();
        const v = get().versions.find((x) => x.id === id);
        if (!v) return;
        // Set the server autosave pointer BEFORE loading the CV, so the
        // debounced save can't write this CV back onto the old active row.
        if (get().cloud) {
          const result = await setActiveVersion(id);
          if (!result.ok || !scope.current()) return;
        }
        useCVStore.getState().hydrateFromCloud({ cv: v.cv, template: v.template, baseline: v.baseline, binding: get().cloud ? { id, updatedAt: new Date(v.updatedAt).toISOString() } : undefined });
        set({ activeId: id });
      },

      recordExport: async (input) => {
        const { cloud, activeId } = get();
        // In cloud mode the active row is live-synced to the current CV, so just
        // stamp it exported. Otherwise (local, or cloud with nothing active yet)
        // file a fresh version snapshot.
        if (cloud && activeId) {
          await markVersionExported(activeId);
          await get().refreshFromCloud();
          return;
        }
        await get().saveVersion({ ...input, exported: true });
      },

      share: async (id) => {
        if (!get().cloud) return null; // sharing requires a cloud-backed version
        const res = await shareVersion(id);
        await get().refreshFromCloud();
        return res.ok ? res.token : null;
      },

      unshare: async (id) => {
        if (!get().cloud) return;
        await unshareVersion(id);
        await get().refreshFromCloud();
      },

      clear: () => { ++refreshSequence; set({ versions: [], activeId: null, cloud: false, loading: false, migrationNote: null }); },

      migrateLocalToCloud: async (expectedActorId) => {
        const scope = libraryScope();
        const actorId = expectedActorId ?? scope.actorId;
        if (expectedActorId && scope.actorId && expectedActorId !== scope.actorId) return;
        if (get().cloud) return; // already in cloud mode — nothing local left to move
        const toMigrate = get().versions;
        if (toMigrate.length === 0) {
          await get().refreshFromCloud();
          return;
        }
        let migrated = 0;
        for (const v of toMigrate) {
          if (!scope.current()) return;
          const res = await createVersion({
            title: v.name,
            company: v.company || null,
            template: v.template,
            data: v.cv,
            baseline: v.baseline,
            exported: Boolean(v.lastExportedAt),
            makeActive: false,
          }, actorId);
          if (!scope.current() || (!res.ok && res.reason === "account-changed")) return;
          if (res.ok) migrated++;
        }
        await get().refreshFromCloud();
        if (!scope.current()) return;
        const total = toMigrate.length;
        const note =
          migrated === total
            ? `Moved ${migrated} saved version${migrated === 1 ? "" : "s"} from this browser to your account.`
            : migrated > 0
              ? `Moved ${migrated} of ${total} saved versions from this browser to your account, the rest stayed put, try saving them again.`
              : `Couldn't move your ${total} saved version${total === 1 ? "" : "s"} from this browser to your account, try saving ${total === 1 ? "it" : "them"} again.`;
        set({ migrationNote: note });
      },

      dismissMigrationNote: () => set({ migrationNote: null }),
    }),
    {
      // Anonymous default; StorageScope rebinds per signed-in user id.
      name: "orire-library:anon:v1",
      // Never cache server-backed rows in localStorage; only persist the local
      // (anonymous) library.
      partialize: (s) =>
        s.cloud
          ? { lastCompany: s.lastCompany }
          : { versions: s.versions, activeId: s.activeId, lastCompany: s.lastCompany },
    },
  ),
);

/** Group versions by company (newest-updated first within each group), Unfiled last. */
export function groupByCompany(versions: CvVersion[]): { company: string; items: CvVersion[] }[] {
  const map = new Map<string, CvVersion[]>();
  for (const v of versions) {
    const key = v.company.trim() || UNFILED;
    (map.get(key) ?? map.set(key, []).get(key)!).push(v);
  }
  const groups = [...map.entries()].map(([company, items]) => ({
    company,
    items: items.sort((a, b) => b.updatedAt - a.updatedAt),
  }));
  groups.sort((a, b) => {
    if (a.company === UNFILED) return 1;
    if (b.company === UNFILED) return -1;
    return (b.items[0]?.updatedAt ?? 0) - (a.items[0]?.updatedAt ?? 0);
  });
  return groups;
}
