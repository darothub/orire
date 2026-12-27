"use client";

import type { ExperienceItem } from "@/lib/cv/schema";
import { useCVStore } from "@/lib/store/cvStore";
import { EditableText } from "./EditableText";
import { usePreviewEditing } from "./PreviewEditing";

/**
 * The location after a company name, e.g. "Fabrikam · United Kingdom". An empty
 * one is offered only on the paper being edited (`.paper.is-editing`): Live edit
 * stays on across screens, and exports and thumbnails must not show the prompt.
 */
export function ExperienceLocation({ exp, separator = " · " }: { exp: ExperienceItem; separator?: string }) {
  const previewEdit = usePreviewEditing();
  const updateExperience = useCVStore((s) => s.updateExperience);
  if (!previewEdit) return exp.location ? `${separator}${exp.location}` : null;
  const field = (
    <EditableText
      as="span"
      value={exp.location ?? ""}
      placeholder="Location"
      onCommit={(location) => updateExperience(exp.id, { location })}
    />
  );
  return exp.location ? <>{separator}{field}</> : <span className="oe-optional" data-sep={separator}>{field}</span>;
}
