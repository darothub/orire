"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

type Option = { id: string; label: string; hint?: string; icon?: string };

/** A single keyboard pattern for the agent picker and the attachment menu. */
export function ComposerMenu<T extends Option>({ label, items, selected, disabled, onChoose, children }: {
  label: string;
  items: readonly T[];
  selected?: string;
  disabled: boolean;
  onChoose: (item: T) => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const picker = selected !== undefined;
  useEffect(() => {
    if (!open) return;
    const panel = menu.current;
    (panel?.querySelector<HTMLButtonElement>('[aria-checked="true"]') ?? panel?.querySelector("button"))?.focus();
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !panel?.contains(event.target) && !trigger.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  return (
    <div className={picker ? "occ4-modepick" : "occ4-tools"} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
      <button type="button" className={picker ? "occ4-mode-btn" : "occ4-plus"} ref={trigger}
        aria-label={label} aria-haspopup="menu" aria-expanded={open} disabled={disabled}
        onClick={() => setOpen(o => !o)}>{children}</button>
      {open && (
        <div className="occ4-mode-menu" role="menu" aria-label={label} ref={menu} onKeyDown={event => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            close();
          }
          if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
            event.preventDefault();
            const buttons = Array.from(event.currentTarget.querySelectorAll("button"));
            const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
            const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
              : (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
            buttons[next]?.focus();
          }
        }}>
          {items.map(item => (
            <button type="button" key={item.id} tabIndex={-1} role={picker ? "menuitemradio" : "menuitem"}
              aria-checked={picker ? selected === item.id : undefined}
              className={`occ4-mode-item${selected === item.id ? " on" : ""}`}
              disabled={disabled} onClick={() => { close(); onChoose(item); }}>
              <span className="occ4-mode-item-top">
                {item.icon && <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden><path d={item.icon} /></svg>}
                <b>{item.label}</b>
                {selected === item.id && <span aria-hidden>✓</span>}
              </span>
              {item.hint && <span className="occ4-mode-desc">{item.hint}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
