"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { V4FrameHead } from "./V4FrameHead";
import { V4Shell } from "./V4Shell";

/**
 * The Copilot's frame inside the v4 shell: the studio header with the Copilot
 * switch on, the Copilot panel in the slot the studio tools use, and the chat
 * filling the rest of the viewport (the chat scrolls inside it, so the page
 * itself never leaves empty space below).
 */
export function V4CopilotFrame({ panel, drawerOpen, onCloseDrawer, children }: { panel: ReactNode; drawerOpen: boolean; onCloseDrawer: () => void; children: ReactNode }) {
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!drawerOpen) return;
    const panel = bodyRef.current?.querySelector<HTMLElement>(".v4-cop-panel");
    if (!panel) return;
    const scope = panel;
    const mobile = window.matchMedia("(max-width: 860px)");
    const closeOnResize = () => { if (!mobile.matches) onCloseDrawer(); };
    mobile.addEventListener("change", closeOnResize);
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
          (event.shiftKey ? last : first).focus({ preventScroll: true });
        }
      }
    }
    document.addEventListener("keydown", keydown, true);
    return () => {
      cancelAnimationFrame(frame);
      mobile.removeEventListener("change", closeOnResize);
      document.removeEventListener("keydown", keydown, true);
    };
  }, [drawerOpen, onCloseDrawer]);

  return (
    <V4Shell active="copilot" label="Copilot">
      <div className="v4-frame v4-frame--chat">
        <V4FrameHead subtitle="Ask in plain words. Switch Copilot off for the studio tools." copilotOn />
        <div ref={bodyRef} className={`v4-frame-body v4-cop-body${drawerOpen ? " v4-cop-body--open" : ""}`}>
          <button type="button" className="v4-cop-backdrop" aria-label="Close Copilot menu" tabIndex={-1} onClick={onCloseDrawer} />
          {panel}
          <div className="v4-frame-content v4-cop-content" inert={drawerOpen}>{children}</div>
        </div>
      </div>
    </V4Shell>
  );
}
