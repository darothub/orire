"use client";

import { createContext, useContext, type ReactNode } from "react";
import { useUIStore } from "@/lib/store/uiStore";

const ReadOnlyPreview = createContext(false);

/** Copilot edits its own draft through Occ4Editor, never through Studio's
 * template callbacks, even when Studio's Live edit toggle is enabled. */
export function ReadOnlyCvPreview({ children }: { children: ReactNode }) {
  return <ReadOnlyPreview.Provider value={true}>{children}</ReadOnlyPreview.Provider>;
}

export function usePreviewEditing() {
  const enabled = useUIStore(s => s.previewEdit);
  const readOnly = useContext(ReadOnlyPreview);
  return enabled && !readOnly;
}
