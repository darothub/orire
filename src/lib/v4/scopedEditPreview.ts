import type { CVData } from "@/lib/cv/schema";
import { sameCvContent } from "./cvResource";
import { applyCvEdit, type CvEdit, type CvEntrySection, type AtomicCvEdit } from "./structuredCvEdit";

export type ScopedEditPreview = { label: string; oldText: string; newText: string };
const sectionLabels = {
  experience: "Experience", education: "Education", projects: "Project",
  skills: "Skills", certifications: "Certification", links: "Contact link",
};
const names = { experience: "company", education: "institution", projects: "name", skills: "category", certifications: "name", links: "label" };
const fieldLabels: Record<string, string> = {
  fullName: "Name", title: "Headline", summary: "Summary", email: "Email", phone: "Phone",
  company: "Employer", role: "Role", location: "Location", startDate: "Start date", endDate: "End date",
  institution: "Institution", degree: "Degree", field: "Field of study", details: "Details",
  category: "Category", name: "Name", issuer: "Issuer", date: "Date", url: "URL", label: "Label",
  current: "Current role", highlights: "Bullets", items: "Skills",
};

function entry(cv: CVData, section: CvEntrySection, id: string) {
  const values = section === "links" ? cv.basics.links : cv[section];
  const matches = values.filter(item => item.id === id);
  return matches.length === 1 ? matches[0] as unknown as Record<string, unknown> : null;
}

function heading(section: CvEntrySection, row: Record<string, unknown>) {
  const name = row[names[section]];
  return sectionLabels[section] + (typeof name === "string" && name.trim() ? " · " + name : "");
}

function describeEntry(row: Record<string, unknown>) {
  return Object.entries(row).flatMap(([key, value]) => {
    if (key === "id" || value === undefined || value === "" || Array.isArray(value) && !value.length) return [];
    const text = Array.isArray(value) ? value.join("\n") : typeof value === "boolean" ? value ? "Yes" : "No" : String(value);
    return [(fieldLabels[key] ?? key) + ": " + text];
  }).join("\n");
}

/** The review may omit unchanged siblings only when the complete candidate
 * exactly equals the deterministic operation. Otherwise use the full diff. */
export function scopedEditPreview(before: CVData, after: CVData, edit: CvEdit): ScopedEditPreview | null {
  if (edit.kind === "batch") return null;
  const source = { data: before, template: "" };
  const expected = applyCvEdit(source, edit);
  if (!expected.ok || !sameCvContent(expected.content, { data: after, template: "" })) return null;
  if (edit.kind === "set-field" && edit.section === "basics") {
    return { label: fieldLabels[edit.field], oldText: edit.expectedValue, newText: edit.value };
  }
  if (edit.kind === "create-entry") {
    const row = entry(after, edit.section, edit.entry.id);
    return row && { label: "Add " + heading(edit.section, row), oldText: "", newText: describeEntry(row) };
  }
  if (edit.kind === "merge-skill-groups") {
    const source = entry(before, "skills", edit.sourceId);
    const target = entry(before, "skills", edit.targetId);
    const merged = entry(after, "skills", edit.targetId);
    return source && target && merged && {
      label: "Merge skill groups",
      oldText: describeEntry(source) + "\n\n" + describeEntry(target),
      newText: describeEntry(merged),
    };
  }
  const section = edit.kind === "set-link" ? "links" : edit.section;
  const row = entry(before, section, edit.entryId);
  if (!row) return null;
  const label = heading(section, row);
  if (edit.kind === "remove-entry") return { label: "Remove " + label, oldText: describeEntry(row), newText: "" };
  if (edit.kind === "set-field" || edit.kind === "set-link") {
    return { label: label + " · " + (fieldLabels[edit.field] ?? edit.field), oldText: edit.expectedValue, newText: edit.value };
  }
  if (edit.kind === "deduplicate-list") return {
    label: label + " · remove exact duplicates",
    oldText: edit.expectedValues.join("\n"), newText: [...new Set(edit.expectedValues)].join("\n"),
  };
  const itemLabel = edit.section === "skills" ? "skill" : "bullet";
  if (edit.action === "append") return { label: label + " · add " + itemLabel, oldText: "", newText: edit.value };
  if (edit.action === "move") return { label: label + " · move " + itemLabel,
    oldText: (edit.index + 1) + ". " + edit.expectedValue, newText: (edit.toIndex + 1) + ". " + edit.expectedValue };
  return { label: label + " · " + itemLabel + " " + (edit.index + 1),
    oldText: edit.expectedValue, newText: edit.action === "replace" ? edit.value ?? "" : "" };
}

export function scopedEditPreviews(before: CVData, after: CVData, edit: CvEdit): ScopedEditPreview[] | null {
  if (edit.kind !== "batch") {
    const preview = scopedEditPreview(before, after, edit);
    return preview ? [preview] : null;
  }
  const expected = applyCvEdit({ data: before, template: "" }, edit);
  if (!expected.ok || !sameCvContent(expected.content, { data: after, template: "" })) return null;
  const previews: ScopedEditPreview[] = [];
  let current = before;
  for (const operation of edit.edits) {
    const result = applyCvEdit({ data: current, template: "" }, operation);
    if (!result.ok) return null;
    const preview = scopedEditPreview(current, result.content.data, operation);
    if (!preview) return null;
    previews.push(preview);
    current = result.content.data;
  }
  return previews;
}

/** Applied status of a specific operation in a grouped review. It is not
 * inferred from broad-section equality, and does not mark skipped siblings. */
const comparableEntry = (row: Record<string, unknown> | null) => row && JSON.stringify(Object.entries(row)
  .filter(([, value]) => value !== undefined).sort(([a], [b]) => a.localeCompare(b)));

export function scopedOperationApplied(before: CVData, current: CVData, edit: AtomicCvEdit): boolean {
  const expected = applyCvEdit({ data: before, template: "" }, edit);
  if (!expected.ok) return false;
  if (edit.kind === "create-entry") return comparableEntry(entry(current, edit.section, edit.entry.id)) === comparableEntry(entry(expected.content.data, edit.section, edit.entry.id));
  if (edit.kind === "remove-entry") return entry(current, edit.section, edit.entryId) === null;
  if (edit.kind === "merge-skill-groups") return entry(current, "skills", edit.sourceId) === null &&
    comparableEntry(entry(current, "skills", edit.targetId)) === comparableEntry(entry(expected.content.data, "skills", edit.targetId));
  if (edit.kind === "deduplicate-list" || edit.kind === "list-item" && (edit.action === "remove" || edit.action === "move")) {
    return JSON.stringify(entry(current, edit.section, edit.entryId)?.[edit.list]) === JSON.stringify(entry(expected.content.data, edit.section, edit.entryId)?.[edit.list]);
  }
  if (edit.kind === "list-item" && edit.action === "append" && scopedRewriteApplied(before, edit)) return false;
  return scopedRewriteApplied(current, edit);
}

/** A later edit to an unrelated sibling must not make an already applied
 * single-item proposal appear actionable again. Undo restores the old value. */
export function scopedRewriteApplied(current: CVData, edit: CvEdit): boolean {
  if (edit.kind === "set-field" && edit.section === "basics") return current.basics[edit.field] === edit.value && edit.expectedValue !== edit.value;
  if (edit.kind === "set-field" || edit.kind === "set-link") {
    const row = entry(current, edit.kind === "set-link" ? "links" : edit.section, edit.entryId);
    return row?.[edit.field] === edit.value && edit.expectedValue !== edit.value;
  }
  if (edit.kind !== "list-item" || (edit.action !== "replace" && edit.action !== "append")) return false;
  const row = entry(current, edit.section, edit.entryId);
  const values = row?.[edit.list];
  if (edit.action === "append") return Array.isArray(values) && values.includes(edit.value);
  return Array.isArray(values) && typeof edit.value === "string" && edit.value !== edit.expectedValue && values[edit.index] === edit.value;
}
