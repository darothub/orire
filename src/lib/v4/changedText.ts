import type { CVData } from "@/lib/cv/schema";

/** Every piece of text a CV shows, without internal ids. */
function texts(value: unknown): string[] {
  if (typeof value === "string") return value.trim() ? [value.trim()] : [];
  if (Array.isArray(value)) return value.flatMap(texts);
  if (value && typeof value === "object") return Object.entries(value).flatMap(([key, v]) => key === "id" || key === "order" ? [] : texts(v));
  return [];
}

/**
 * What to point at on the page after a change: the new or reworded text. When something was only removed
 * or moved there is no new text, so point at the entry it belonged to.
 */
export function changedText(before: CVData, after: CVData): string[] {
  const old = new Set(texts(before));
  const added = texts(after).filter(text => !old.has(text));
  if (added.length) return [...new Set(added)];
  const entries = (cv: CVData) => [
    ...cv.experience.map(e => ({ id: e.id, name: e.company || e.role, value: e })), ...cv.projects.map(p => ({ id: p.id, name: p.name, value: p })),
    ...cv.education.map(e => ({ id: e.id, name: e.institution, value: e })), ...cv.skills.map(s => ({ id: s.id, name: s.category, value: s })),
  ];
  const previous = new Map(entries(before).map(e => [e.id, JSON.stringify(e.value)]));
  return entries(after).filter(e => e.name.trim() && previous.has(e.id) && previous.get(e.id) !== JSON.stringify(e.value)).map(e => e.name.trim());
}

const plain = (text: string | null) => (text ?? "").replace(/\s+/g, " ").trim();

/** The smallest element that shows each text: an exact match first, else the tightest one containing it. */
export function findText(root: Element, wanted: string[]): HTMLElement[] {
  const all = [...root.querySelectorAll<HTMLElement>("*")].map(element => ({ element, text: plain(element.textContent) })).filter(e => e.text);
  const found = wanted.flatMap(text => {
    const target = plain(text);
    const matches = all.filter(e => e.text.includes(target));
    const size = Math.min(...matches.map(e => e.text.length));
    // Nested wrappers can hold the same text; the last one is the innermost.
    const tightest = matches.filter(e => e.text.length === size && !matches.some(m => m !== e && m.text.length === size && e.element.contains(m.element)));
    return tightest.slice(0, 1).map(e => e.element);
  });
  return [...new Set(found)];
}
