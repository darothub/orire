"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Layout-independent conversation frame. The compact history drawer is local
 * to the Copilot surface (including on a wide desktop when docked).
 */
export function V4CopilotFrame({ panel, compact, modal, drawerOpen, onCloseDrawer, children }: {
  panel: ReactNode; compact: boolean; modal: boolean; drawerOpen: boolean; onCloseDrawer: () => void; children: ReactNode;
}) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!drawerOpen) return;
    const panel = bodyRef.current?.querySelector<HTMLElement>(".v4-cop-panel");
    if (!panel) return;
    const scope = panel;
    returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusable = () => Array.from(panel.querySelectorAll<HTMLElement>(
      'button:not(:disabled), input:not(:disabled), [href], [tabindex]:not([tabindex="-1"])',
    )).filter(element => element.getClientRects().length > 0 && getComputedStyle(element).visibility === "visible");
    const frame = requestAnimationFrame(() => (focusable()[0] ?? panel).focus({ preventScroll: true }));
    function keydown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseDrawer();
      } else if (event.key === "Tab") {
        const items = focusable();
        const first = items[0] ?? scope;
        const last = items.at(-1) ?? scope;
        const focused = document.activeElement;
        if (!panel?.contains(focused) || focused === panel || (event.shiftKey ? focused === first : focused === last)) {
          event.preventDefault();
          event.stopPropagation();
          (event.shiftKey ? last : first).focus({ preventScroll: true });
        }
      }
    }
    document.addEventListener("keydown", keydown, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", keydown, true);
      // Restore focus to the drawer launcher when it is still mounted.
      // Avoid stealing focus after route changes or when the launcher vanished.
      const previous = returnFocusRef.current;
      returnFocusRef.current = null;
      if (previous?.isConnected && !panel.contains(previous)) previous.focus({ preventScroll: true });
    };
  }, [drawerOpen, onCloseDrawer]);

  return (
      <div className="v4-frame v4-frame--chat" role={modal ? "main" : undefined} aria-label={modal ? "Copilot conversation" : undefined}>
        <div ref={bodyRef} className={`v4-frame-body v4-cop-body${compact ? " v4-cop-body--compact" : ""}${drawerOpen ? " v4-cop-body--open" : ""}`}>
          <button type="button" className="v4-cop-backdrop" aria-label="Close Copilot menu" tabIndex={-1} onClick={onCloseDrawer} />
          {panel}
          <div className="v4-frame-content v4-cop-content" inert={drawerOpen}>{children}</div>
        </div>
      </div>
  );
}
