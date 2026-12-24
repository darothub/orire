"use client";

import { useEffect, type RefObject } from "react";
import { useCVStore } from "@/lib/store/cvStore";
import { useStudioResults } from "@/lib/store/studioResultStore";
import { findText } from "./changedText";

/** How long a change stays marked; matches the cv-changed animation. */
const MARK_MS = 3200;
const TOP_BAR = 84;

/**
 * After a change is approved in Copilot, bring it into view on the CV and mark it briefly. If the CV is
 * not on screen at the time, this happens when the user next opens it, unless the CV has moved on.
 */
export function useShowChange(root: RefObject<HTMLElement | null>) {
  const cv = useCVStore(s => s.cv);
  const change = useStudioResults(s => s.landed);
  useEffect(() => {
    if (!change || change.cv !== cv) return;
    let frame = 0;
    let tries = 0;
    const show = () => {
      const paper = root.current?.querySelector(".v4-paper-crop");
      // The paper is measured and scaled before it is shown.
      if (!paper || getComputedStyle(paper).visibility !== "visible" || !paper.clientHeight) {
        if (++tries < 60) frame = requestAnimationFrame(show);
        return;
      }
      useStudioResults.getState().setLanded(null);
      const marked = findText(paper, change.texts);
      const first = marked[0]?.getBoundingClientRect();
      if (!first) return;
      if (first.top < TOP_BAR || first.bottom > window.innerHeight - 24) {
        const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        marked[0].scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
      }
      // Marks are decoration on finished markup, so they are cleaned up on their own timer, not with this effect.
      marked.forEach(element => element.classList.add("cv-changed"));
      setTimeout(() => marked.forEach(element => element.classList.remove("cv-changed")), MARK_MS);
    };
    frame = requestAnimationFrame(show);
    return () => cancelAnimationFrame(frame);
  }, [change, cv, root]);
}
