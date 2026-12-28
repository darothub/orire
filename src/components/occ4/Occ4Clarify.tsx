"use client";

import type { ReactNode } from "react";

export type ClarifyChoice = { label: string; hint?: string };

/**
 * A pop-up over the message box, shown when a request could mean different things. Choosing continues the request, and typing a reply still works.
 */
export function Occ4Clarify({ question, choices, note, disabled, onChoose, onOther, onClose }: {
  question: string;
  choices: readonly ClarifyChoice[];
  note?: ReactNode;
  disabled: boolean;
  onChoose: (index: number) => void;
  onOther: () => void;
  onClose: () => void;
}) {
  return (
    <section className="occ4-clarify" role="dialog" aria-label={question}
      onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}>
      <header>
        <b>{question}</b>
        <button type="button" aria-label="Close choices" disabled={disabled} onClick={onClose}>×</button>
      </header>
      <ul>
        {choices.map((choice, i) => (
          <li key={i}>
            <button type="button" disabled={disabled} onClick={() => onChoose(i)}>
              <span>{choice.label}</span>
              {choice.hint && <small>{choice.hint}</small>}
            </button>
          </li>
        ))}
        <li><button type="button" className="occ4-clarify-other" disabled={disabled} onClick={onOther}>Something else…</button></li>
      </ul>
      {note && <small className="occ4-clarify-note">{note}</small>}
    </section>
  );
}
