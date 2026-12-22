"use client";

import type { ReactNode } from "react";
import "./surfaces.css";

interface DiffProps {
  /** The current text (struck through). */
  oldText: string;
  /** The proposed replacement (highlighted). */
  newText: string;
  /** Why the change was made — surfaces the fact-grounding. */
  why?: string;
  /** Header label. Default "Suggested edit". */
  heading?: string;
  /** Show the "fact-grounded" note in the header. Default true. */
  grounded?: boolean;
  /** Accept handler — the Accept button renders only when provided. */
  onAccept?: () => void;
  /** Reject handler — the Reject button renders only when provided. */
  onReject?: () => void;
}

const Check = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
    <path d="M20 6L9 17l-5-5" />
  </svg>
);

/**
 * Marks the words that differ between two texts, keeping their whitespace intact.
 * Returns null for wholesale rewrites, where word marks would only add noise.
 */
function markWords(oldText: string, newText: string) {
  const a = oldText.split(/(\s+)/), b = newText.split(/(\s+)/);
  if (a.length * b.length > 250_000) return null;
  const size = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      size[i][j] = a[i] === b[j] ? size[i + 1][j + 1] + 1 : Math.max(size[i + 1][j], size[i][j + 1]);
  const keptA = new Set<number>(), keptB = new Set<number>();
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) { keptA.add(i++); keptB.add(j++); }
    else if (size[i + 1][j] >= size[i][j + 1]) i++;
    else j++;
  }
  const words = (parts: string[]) => parts.filter(part => part.trim()).length;
  if (words(a.filter((_, i) => keptA.has(i))) * 2 < words(a)) return null;
  const mark = (parts: string[], kept: Set<number>, Tag: "del" | "ins") => {
    const nodes: ReactNode[] = [];
    // Whitespace between two changed words belongs to the same highlight.
    const changed = (i: number) => i >= 0 && i < parts.length && (parts[i].trim()
      ? !kept.has(i) : !!parts[i - 1]?.trim() && !kept.has(i - 1) && !!parts[i + 1]?.trim() && !kept.has(i + 1));
    for (let i = 0; i < parts.length;) {
      const marked = changed(i), start = i;
      while (i < parts.length && changed(i) === marked) i++;
      const text = parts.slice(start, i).join("");
      nodes.push(marked ? <Tag key={start}>{text}</Tag> : text);
    }
    return nodes;
  };
  return { old: mark(a, keptA, "del"), new: mark(b, keptB, "ins") };
}

/**
 * The trust primitive: every AI edit shown before → after with a reason and an
 * accept/reject choice. Reused by the quality coach, full Refine, and OCC.
 */
export function Diff({
  oldText,
  newText,
  why,
  heading = "Suggested edit",
  grounded = true,
  onAccept,
  onReject,
}: DiffProps) {
  const marks = markWords(oldText, newText);
  return (
    <div className="or-diff">
      <div className="or-diff__head">
        <span>{heading}</span>
        {grounded && <span className="or-diff__grounded">fact-grounded</span>}
      </div>
      <div className="or-diff__body">
        <div className={`or-diff__old${marks ? " or-diff__old--words" : ""}`}>{marks?.old ?? oldText}</div>
        <div className="or-diff__new">{marks?.new ?? newText}</div>
        {why && (
          <div className="or-diff__why">
            <Check />
            {why}
          </div>
        )}
      </div>
      {(onAccept || onReject) && (
        <div className="or-diff__actions">
          {onReject && (
            <button type="button" className="or-diff__rej" onClick={onReject}>
              Reject
            </button>
          )}
          {onAccept && (
            <button type="button" className="or-diff__acc" onClick={onAccept}>
              Accept change
            </button>
          )}
        </div>
      )}
    </div>
  );
}
