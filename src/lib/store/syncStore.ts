"use client";

import { create } from "zustand";
import type { CVData } from "@/lib/cv/schema";

/** Cloud autosave status for the signed-in user's working CV. */
export type SyncStatus = "idle" | "saving" | "saved" | "error";

/** The exact working state last written to the server, compared by reference. */
export interface SavedSnapshot {
  cv: CVData;
  activeTemplate: string;
  baseline: CVData | null;
}

interface SyncState {
  status: SyncStatus;
  saved: SavedSnapshot | null;
  setStatus: (status: SyncStatus) => void;
}

/** Not persisted — reflects the live autosave state only for this session. */
export const useSyncStore = create<SyncState>((set) => ({
  status: "idle",
  saved: null,
  setStatus: (status) => set({ status }),
}));
