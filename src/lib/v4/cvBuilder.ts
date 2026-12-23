import {
  ALL_SECTIONS, SECTION_LABELS, blankCV,
  type CVData, type CertificationItem, type EducationItem, type ExperienceItem, type ProjectItem, type SectionKey,
} from "@/lib/cv/schema";

/** The Create CV screen's steps: contact details, one per CV section, then the final check. */
export type BuilderStep = "contact" | SectionKey | "review";

export interface BuilderStepInfo {
  key: BuilderStep;
  label: string;
  title: string;
  hint: string;
}

/** Summary comes last: it is easier to write once the rest of the CV exists. */
export const BUILDER_STEPS: readonly BuilderStepInfo[] = [
  { key: "contact", label: "Contact", title: "Contact details", hint: "How recruiters reach you, and the job title you want next." },
  { key: "experience", label: SECTION_LABELS.experience, title: "Work experience", hint: "Start with your most recent role. Internships and volunteering count too." },
  { key: "education", label: SECTION_LABELS.education, title: "Education", hint: "Degrees, bootcamps and courses." },
  { key: "skills", label: SECTION_LABELS.skills, title: "Skills", hint: "List the skills you would be happy to be asked about in an interview." },
  { key: "projects", label: SECTION_LABELS.projects, title: "Projects", hint: "Things you built or led outside a job. Leave this empty if you have none." },
  { key: "certifications", label: SECTION_LABELS.certifications, title: "Certifications", hint: "Licences, certificates and awards. Leave this empty if you have none." },
  { key: "summary", label: SECTION_LABELS.summary, title: "Summary", hint: "Two or three sentences on who you are and what you bring." },
  { key: "review", label: "Review", title: "Review and save", hint: "Fix anything that is missing, then save." },
];

/** The step named in the URL, or null when it names none. */
export function builderStep(value: string | null): BuilderStepInfo | null {
  return BUILDER_STEPS.find((s) => s.key === value) ?? null;
}

/** An empty CV with no placeholder entries, so nothing blank is ever saved or printed. */
export function newBuilderCv(): CVData {
  return { ...blankCV(), experience: [], education: [] };
}

const filled = (value?: string) => !!value?.trim();
const anyFilled = (...values: (string | undefined)[]) => values.some(filled);

function trimBullets<T extends { highlights: string[] }>(entry: T): T {
  return entry.highlights.every(filled) ? entry : { ...entry, highlights: entry.highlights.filter(filled) };
}
function keep<T>(list: T[], hasContent: (item: T) => boolean, tidy: (item: T) => T = (item) => item): T[] {
  const next = list.filter(hasContent).map(tidy);
  return next.length === list.length && next.every((item, i) => item === list[i]) ? list : next;
}

/**
 * Drop entries and bullets with nothing typed in them. Partly filled entries stay, whatever is
 * missing, so tidying never loses the user's words. Returns the same object when nothing changed.
 */
export function dropEmptyEntries(cv: CVData): CVData {
  const links = keep(cv.basics.links, (l) => anyFilled(l.label, l.url));
  const next: CVData = {
    ...cv,
    basics: links === cv.basics.links ? cv.basics : { ...cv.basics, links },
    experience: keep(cv.experience, (e) => anyFilled(e.role, e.company, e.location, e.startDate, e.endDate, ...e.highlights), trimBullets),
    education: keep(cv.education, (e) => anyFilled(e.institution, e.degree, e.field, e.startDate, e.endDate, e.details)),
    skills: keep(cv.skills, (g) => g.items.some(filled)),
    projects: keep(cv.projects, (p) => anyFilled(p.name, p.role, p.url, p.startDate, p.endDate, ...p.highlights), trimBullets),
    certifications: keep(cv.certifications, (c) => anyFilled(c.name, c.issuer, c.date, c.url)),
  };
  return (Object.keys(next) as (keyof CVData)[]).every((k) => next[k] === cv[k]) ? cv : next;
}

/** DOM id of a builder field, shared by the forms and the review step's Fix buttons. */
export const fieldId = (owner: string, field: string) => `cvb-${owner}-${field}`;

export interface BuilderIssue {
  step: BuilderStep;
  /** Entry the issue is about, so its card opens; undefined for a whole section. */
  entryId?: string;
  /** DOM id to focus; undefined focuses the section heading. */
  focus?: string;
  message: string;
  /** `fix` is something a recruiter would miss; `tip` is optional polish. */
  level: "fix" | "tip";
}

/** Where a Fix button points: the entry to open and the field to focus. */
export type FixTarget = Pick<BuilderIssue, "entryId" | "focus">;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** What an entry is called in its card and in the review list. */
export const entryName = {
  experience: (e: ExperienceItem) => [e.role, e.company].filter(filled).join(", ") || "Untitled role",
  education: (e: EducationItem) => [e.degree, e.institution].filter(filled).join(", ") || "Untitled qualification",
  projects: (p: ProjectItem) => p.name.trim() || "Untitled project",
  certifications: (c: CertificationItem) => c.name.trim() || "Untitled certification",
};

/** Everything worth fixing before the CV goes out, in step order. Never blocks saving. */
export function builderIssues(source: CVData): BuilderIssue[] {
  const cv = dropEmptyEntries(source);
  const b = cv.basics;
  const out: BuilderIssue[] = [];
  const add = (step: BuilderStep, level: BuilderIssue["level"], message: string, focus?: string, entryId?: string) =>
    out.push({ step, level, message, focus, entryId });
  const missing = (step: BuilderStep, id: string, name: string, value: string | undefined, field: string, label: string) => {
    if (!filled(value)) add(step, "fix", `${name}: add the ${label}`, fieldId(id, field), id);
  };

  if (!filled(b.fullName)) add("contact", "fix", "Add your full name", fieldId("contact", "fullName"));
  if (!filled(b.email)) add("contact", "fix", "Add your email address", fieldId("contact", "email"));
  else if (!EMAIL.test(b.email.trim())) add("contact", "fix", "Check your email address, it looks incomplete", fieldId("contact", "email"));
  if (!filled(b.title)) add("contact", "tip", "Add the job title you want", fieldId("contact", "title"));

  if (!cv.experience.length && !cv.projects.length) add("experience", "fix", "Add at least one role or project");
  for (const e of cv.experience) {
    const name = entryName.experience(e);
    missing("experience", e.id, name, e.role, "role", "job title");
    missing("experience", e.id, name, e.company, "company", "company");
    if (!filled(e.startDate)) add("experience", "tip", `${name}: add a start date`, fieldId(e.id, "startDate"), e.id);
    if (!e.highlights.length) add("experience", "tip", `${name}: add what you did and achieved`, fieldId(e.id, "addBullet"), e.id);
  }
  for (const e of cv.education) {
    const name = entryName.education(e);
    missing("education", e.id, name, e.degree, "degree", "qualification");
    missing("education", e.id, name, e.institution, "institution", "school");
  }
  if (!cv.skills.length) add("skills", "tip", "Add a few skills");
  for (const p of cv.projects) missing("projects", p.id, entryName.projects(p), p.name, "name", "project name");
  for (const c of cv.certifications) missing("certifications", c.id, entryName.certifications(c), c.name, "name", "name");
  if (!filled(b.summary)) add("summary", "tip", "Add a short summary", fieldId("summary", "text"));

  // A section with content that is switched off in the Studio would silently not print.
  for (const key of ALL_SECTIONS) {
    if (!cv.order.includes(key) && stepHasContent(cv, key)) add(key, "fix", `${SECTION_LABELS[key]} is hidden, so it won’t appear on your CV`);
  }
  return out.sort((x, y) => stepIndex(x.step) - stepIndex(y.step));
}

const stepIndex = (key: BuilderStep) => BUILDER_STEPS.findIndex((s) => s.key === key);

/** Whether the user has put anything in this step yet. */
export function stepHasContent(cv: CVData, step: BuilderStep): boolean {
  switch (step) {
    case "contact": return anyFilled(cv.basics.fullName, cv.basics.title, cv.basics.email, cv.basics.phone, cv.basics.location);
    case "summary": return filled(cv.basics.summary);
    case "review": return false;
    default: return cv[step].length > 0;
  }
}

export type StepStatus = "empty" | "fix" | "done";

/** The marker each step shows: untouched, needs fixing, or done. Untouched steps never nag. */
export function stepStatuses(source: CVData): Record<BuilderStep, StepStatus> {
  const cv = dropEmptyEntries(source);
  const broken = new Set(builderIssues(cv).filter((i) => i.level === "fix").map((i) => i.step));
  return Object.fromEntries(BUILDER_STEPS.map(({ key }) =>
    [key, !stepHasContent(cv, key) ? "empty" : broken.has(key) ? "fix" : "done"])) as Record<BuilderStep, StepStatus>;
}

/** Skills typed or pasted as a list, minus blanks and ones the CV already has. */
export function newSkills(input: string, existing: string[]): string[] {
  const seen = new Set(existing.map((s) => s.trim().toLowerCase()));
  return input.split(/[,;\n]/).map((s) => s.trim()).filter((s) => {
    const key = s.toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
