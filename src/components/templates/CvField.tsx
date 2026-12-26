"use client";

import { createContext, useContext, useId, type KeyboardEvent, type ReactNode } from "react";
import type { SectionKey } from "@/lib/cv/schema";

/** A value on the CV and the form field that edits it. */
export interface CvFieldRef {
  section: "contact" | SectionKey;
  /** Entry id, for sections that repeat. */
  entry?: string;
  /** Form field to focus. Omitted, the section or entry opens. */
  field?: string;
  /** The piece of text that was picked, so it can stay outlined while its field is in use. */
  source?: string;
}

/** Set by the CV Studio only, so exports, thumbnails and other previews render plain text. */
export const CvFieldOpener = createContext<{ open: (ref: CvFieldRef) => void; picked?: string } | null>(null);

type Props = Omit<CvFieldRef, "source"> & { as?: "span" | "p" | "div"; className?: string; href?: string; children: ReactNode };

/**
 * CV text that can't be typed over in place: dates, links, contact details, skills. In the Studio it
 * opens its field in the Details panel; everywhere else it is the plain element (or link) it always was.
 */
export function CvField({ section, entry, field, as: Tag = "span", className, href, children }: Props) {
  const opener = useContext(CvFieldOpener);
  const source = useId();
  if (!opener || !children) {
    if (href) return <a href={href} className={className}>{children}</a>;
    return <Tag className={className}>{children}</Tag>;
  }
  const activate = () => opener.open({ section, entry, field, source });
  return (
    <Tag
      className={`${className ?? ""} oe-field${opener.picked === source ? " is-picked" : ""}`.trim()}
      role="button"
      tabIndex={0}
      title="Edit in Details"
      onClick={(e) => { e.stopPropagation(); activate(); }}
      onKeyDown={(e: KeyboardEvent) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        activate();
      }}
    >
      {children}
    </Tag>
  );
}
