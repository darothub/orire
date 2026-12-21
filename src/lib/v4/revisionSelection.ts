import { isCvContent, type CvContent } from "./cvResource";

type Bag = Record<string, unknown>;
type Patch = { label: string; before: unknown; after: unknown; apply: (current: CvContent) => boolean };
export type RevisionChange = { id: number; label: string; current: string; restored: string; available: boolean };
const bag = (v: unknown) => v && typeof v === "object" && !Array.isArray(v) ? v as Bag : null;
const canonical = (v: unknown): unknown => Array.isArray(v) ? v.map(canonical) : bag(v) ?
  Object.fromEntries(Object.keys(bag(v)!).sort().filter(k => bag(v)![k] !== undefined).map(k => [k, canonical(bag(v)![k])])) : v;
const equal = (a: unknown, b: unknown) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
const sectionNames = { experience: "Experience", education: "Education", skills: "Skills", projects: "Projects", certifications: "Certifications" } as const;
type Section = keyof typeof sectionNames;
const fields: Record<Section, string[]> = {
  experience: ["company", "role", "location", "startDate", "endDate", "current", "highlights"],
  education: ["institution", "degree", "field", "startDate", "endDate", "details"],
  skills: ["category", "items"], projects: ["name", "role", "url", "startDate", "endDate", "highlights"],
  certifications: ["name", "issuer", "date", "url"],
};
const fieldNames: Record<string, string> = { fullName: "Name", title: "Headline", summary: "Summary", email: "Email", phone: "Phone", location: "Location",
  links: "Links", startDate: "Start date", endDate: "End date", current: "Current role", highlights: "Bullets", items: "Skills", url: "URL" };
const fieldName = (key: string) => fieldNames[key] ?? key[0].toUpperCase() + key.slice(1);
function format(value: unknown): string {
  if (value === undefined || value === null || value === "" || Array.isArray(value) && !value.length) return "Empty";
  if (Array.isArray(value)) return value.map(format).join("\n");
  if (typeof value === "boolean") return value ? "Yes" : "No";
  const obj = bag(value);
  if (obj) return Object.entries(obj).filter(([k, v]) => k !== "id" && v !== undefined).map(([k, v]) => fieldName(k) + ": " + format(v)).join("\n");
  return String(value);
}
const unique = (values: string[]) => new Set(values).size === values.length;
const legacyOrder = (values: string[], other: string[]) => values.filter(v => other.includes(v));
function uniqueIndex(values: string[], value: string) {
  const index = values.indexOf(value);
  return index !== -1 && index === values.lastIndexOf(value) ? index : -1;
}
type GetBag = (current: CvContent) => Bag | null;

function scalar(label: string, before: unknown, after: unknown, get: GetBag, field: string): Patch {
  return { label, before, after, apply(current) {
    const obj = get(current);
    if (!obj || !equal(obj[field], after)) return false;
    if (before === undefined) delete obj[field]; else obj[field] = structuredClone(before);
    return true;
  } };
}

/** LCS identifies unchanged bullet anchors; repeated/reordered text uses a single
 * guarded list restoration rather than guessing which fact to overwrite. */
function listPatches(label: string, before: string[], after: string[], get: GetBag, field: string): Patch[] {
  if (!unique(before) || !unique(after) || !equal(legacyOrder(before, after), legacyOrder(after, before))) {
    return [scalar(label, before, after, get, field)];
  }
  // With unique strings and equal common order, common values are the LCS.
  const anchors = legacyOrder(before, after);
  const patches: Patch[] = [];
  let bi = 0, ai = 0;
  let previous: string | null = null;
  for (const next of [...anchors, null]) {
    const bEnd = next === null ? before.length : before.indexOf(next);
    const aEnd = next === null ? after.length : after.indexOf(next);
    const old = before.slice(bi, bEnd), newer = after.slice(ai, aEnd);
    const left = previous, right = next;
    if (old.length && !newer.length) {
      // Each removed bullet is separately selectable. Other already-restored
      // bullets in this gap must retain the original order; unknown text conflicts.
      for (const value of old) patches.push({
        label: label + " · Removed item", before: [value], after: [],
        apply(current) {
          const obj = get(current);
          const list = obj?.[field];
          if (!obj || !Array.isArray(list) || !list.every(v => typeof v === "string")) return false;
          const values = list as string[];
          if (!unique(values) || values.includes(value)) return false;
          const l = left === null ? -1 : uniqueIndex(values, left);
          const r = right === null ? values.length : uniqueIndex(values, right);
          if ((left !== null && l < 0) || r < 0 || l >= r) return false;
          const gap = values.slice(l + 1, r);
          if (!equal(gap, old.filter(v => gap.includes(v)))) return false;
          const position = gap.findIndex(v => old.indexOf(v) > old.indexOf(value));
          const index = position === -1 ? r : l + 1 + position;
          obj[field] = [...values.slice(0, index), value, ...values.slice(index)];
          return true;
        },
      });
    } else if (newer.length) {
      // Pair single replacements only when counts agree; otherwise the
      // contiguous rewrite is one atomic change.
      const segments = old.length === newer.length || !old.length
        ? newer.map((v, i) => ({ old: old.length ? [old[i]] : [], newer: [v] }))
        : [{ old, newer }];
      for (const segment of segments) patches.push({
        label: label + (segment.old.length ? " · Edited item" : " · Added item"), before: segment.old, after: segment.newer,
        apply(current) {
          const obj = get(current);
          const list = obj?.[field];
          if (!obj || !Array.isArray(list) || !list.every(v => typeof v === "string")) return false;
          const values = list as string[];
          if (!unique(values)) return false;
          const index = uniqueIndex(values, segment.newer[0]);
          if (index < 0 || !equal(values.slice(index, index + segment.newer.length), segment.newer)) return false;
          const others = [...values.slice(0, index), ...values.slice(index + segment.newer.length)];
          if (segment.old.some(v => others.includes(v))) return false;
          obj[field] = [...values.slice(0, index), ...segment.old, ...values.slice(index + segment.newer.length)];
          return true;
        },
      });
    }
    bi = bEnd + 1; ai = aEnd + 1; previous = next;
  }
  return patches;
}

function changes(before: CvContent, after: CvContent): Patch[] {
  const patches: Patch[] = [];
  function push(label: string, old: unknown, next: unknown, get: GetBag, key: string) {
    if (!equal(old, next)) patches.push(scalar(label, old, next, get, key));
  }
  const b = before.data, a = after.data;
  for (const key of ["fullName", "title", "summary", "email", "phone", "location", "links"] as const) {
    push(fieldName(key), b.basics[key], a.basics[key], c => bag(c.data.basics), key);
  }
  for (const section of Object.keys(sectionNames) as Section[]) {
    const old = b[section], next = a[section];
    const oldIds = old.map(x => x.id), newIds = next.map(x => x.id);
    // Whole section replacement for structural edits is safe only when the
    // current section still exactly matches the revision's after snapshot.
    if (!unique(oldIds) || !unique(newIds) || !equal(oldIds, newIds)) {
      push(sectionNames[section], old, next, c => bag(c.data), section);
      continue;
    }
    old.forEach((row, i) => {
      const o = bag(row)!, n = bag(next[i])!;
      const name = String(o.company || o.name || o.institution || o.category || sectionNames[section]);
      const identity = section === "experience" ? "company" : section === "education" ? "institution" : section === "skills" ? "category" : "name";
      for (const key of fields[section]) {
        const get: GetBag = c => {
          const matches = c.data[section].filter(item => item.id === row.id);
          const item = matches.length === 1 ? bag(matches[0]) : null;
          // A reused record ID must not move historic content to an unrelated
          // employer/project. Its recorded or restored identity is acceptable.
          if (!item || key !== identity && !equal(item[identity], n[identity]) && !equal(item[identity], o[identity])) return null;
          return item;
        };
        if (equal(o[key], n[key])) continue;
        const label = sectionNames[section] + " · " + name + " · " + fieldName(key);
        if ((key === "highlights" || key === "items") && Array.isArray(o[key]) && Array.isArray(n[key])) {
          patches.push(...listPatches(label, o[key] as string[], n[key] as string[], get, key));
        } else push(label, o[key], n[key], get, key);
      }
    });
  }
  push("Section order", b.order, a.order, c => bag(c.data), "order");
  push("Template", before.template, after.template, c => bag(c), "template");
  if (patches.length > 1000) {
    patches.length = 0;
    for (const section of ["basics", "experience", "education", "skills", "projects", "certifications", "order"] as const) {
      push(section === "basics" ? "Profile & contact" : section === "order" ? "Section order" : sectionNames[section],
        b[section], a[section], c => bag(c.data), section);
    }
    push("Template", before.template, after.template, c => bag(c), "template");
  }
  return patches;
}

/** Revision detail and preview are deterministic. IDs are local to one immutable
 * revision and only the server-generated patch plan may change stored content. */
export function revisionChanges(before: CvContent, after: CvContent, current: CvContent): RevisionChange[] {
  if (!isCvContent(before) || !isCvContent(after) || !isCvContent(current)) return [];
  return changes(before, after).map((patch, id) => ({
    id, label: patch.label, current: format(patch.after), restored: format(patch.before),
    available: patch.apply(structuredClone(current)),
  }));
}

export function restoreSelectedChanges(before: CvContent, after: CvContent, current: CvContent, selection: number[]): CvContent | null {
  if (!isCvContent(before) || !isCvContent(after) || !isCvContent(current) ||
    !selection.length || new Set(selection).size !== selection.length) return null;
  const patches = changes(before, after);
  const result = structuredClone(current);
  for (const id of [...selection].sort((a, b) => a - b)) {
    if (!Number.isSafeInteger(id) || id < 0 || !patches[id]?.apply(result)) return null;
  }
  return isCvContent(result) && !equal(current, result) ? result : null;
}
