/**
 * orire — heuristic CV text parser.
 *
 * Fact-grounding: this maps *verbatim* text extracted from an uploaded CV into
 * the CVData model. It never invents content — every value returned traces back
 * to a substring of the source. Anything it cannot confidently classify is left
 * out so the user can fill it in by hand. A later AI layer may re-map the same
 * raw text, but must obey the same rule.
 */

import {
  type ExperienceItem,
  type EducationItem,
  type SkillGroup,
  type ProjectItem,
  type CertificationItem,
  type Link,
  type CVBasics,
  uid,
} from "@/lib/cv/schema";

export interface ParsedCV {
  basics: Partial<CVBasics>;
  experience: ExperienceItem[];
  education: EducationItem[];
  skills: SkillGroup[];
  projects: ProjectItem[];
  certifications: CertificationItem[];
  /** Non-fatal notes about what was/wasn't detected. */
  notes: string[];
}

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
const PHONE_RE = /(\+?\d[\d\s().-]{7,}\d)/;
const URL_RE = /((https?:\/\/)?(www\.)?[a-z0-9-]+\.[a-z]{2,}(\/[^\s,;]*)?)/gi;
const DATE_RANGE_RE =
  /((?:jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december)?\.?,?\s*\d{4}|present|current)\s*[–—\-to]+\s*((?:jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december)?\.?,?\s*\d{4}|present|current)/i;

type SectionKind =
  | "summary"
  | "experience"
  | "education"
  | "skills"
  | "projects"
  | "certifications"
  | "other";

const HEADINGS: Record<Exclude<SectionKind, "other">, RegExp> = {
  summary: /^(professional\s+)?(summary|profile|about(\s+me)?|objective|overview)\s*:?\s*$/i,
  experience:
    /^(work\s+|professional\s+|employment\s+)?(experience|history|employment)\s*:?\s*$/i,
  education: /^(education|academic(\s+background)?|qualifications)\s*:?\s*$/i,
  skills:
    /^(technical\s+|core\s+|key\s+)?(skills|competencies|technologies|expertise|tools)\s*:?\s*$/i,
  projects: /^(projects|portfolio|selected\s+work|personal\s+projects)\s*:?\s*$/i,
  certifications:
    /^(certifications?|licen[sc]es?|certificates?|accreditations?|courses)\s*:?\s*$/i,
};

function detectHeading(line: string): Exclude<SectionKind, "other"> | null {
  const t = line.trim();
  if (!t || t.length > 40) return null;
  for (const [kind, re] of Object.entries(HEADINGS)) {
    if (re.test(t)) return kind as Exclude<SectionKind, "other">;
  }
  return null;
}

const BULLET_RE = /^\s*[•▪◦‣·*\-–—]\s+/;
function isBullet(line: string): boolean {
  return BULLET_RE.test(line);
}
function stripBullet(line: string): string {
  return line.replace(BULLET_RE, "").trim();
}

function looksLikeName(line: string): boolean {
  const t = line.trim();
  if (!t || t.length > 60) return false;
  if (EMAIL_RE.test(t) || /\d/.test(t) || t.includes("@")) return false;
  const words = t.split(/\s+/);
  if (words.length < 2 || words.length > 5) return false;
  // Mostly capitalized or all-caps words.
  return words.every((w) => /^[A-Z][a-zA-Z.'-]*$/.test(w) || /^[A-Z.'-]+$/.test(w));
}

function collectLinks(text: string): Link[] {
  const links: Link[] = [];
  const seen = new Set<string>();
  const matches = text.match(URL_RE) ?? [];
  for (const m of matches) {
    const url = m.trim().replace(/[.,;]$/, "");
    if (url.length < 5) continue;
    const key = url.toLowerCase();
    if (seen.has(key)) continue;
    if (/@/.test(url)) continue;
    seen.add(key);
    let label = "Website";
    if (/linkedin/i.test(url)) label = "LinkedIn";
    else if (/github/i.test(url)) label = "GitHub";
    else if (/gitlab/i.test(url)) label = "GitLab";
    else if (/behance/i.test(url)) label = "Behance";
    else if (/dribbble/i.test(url)) label = "Dribbble";
    else if (/twitter|x\.com/i.test(url)) label = "Twitter";
    links.push({ id: uid("lnk"), label, url });
    if (links.length >= 6) break;
  }
  return links;
}

const EXP_SEP_RE = /\s+(?:at|@|—|–|·|\||,)\s+/i;

/** True when a line looks like the start of a new experience entry. */
function isExperienceHeader(line: string): boolean {
  if (isBullet(line)) return false;
  return DATE_RANGE_RE.test(line) || EXP_SEP_RE.test(line);
}

/** A line that is just a date range, e.g. "September 2022 – Jan 2025". */
function isDateOnly(line: string): boolean {
  return DATE_RANGE_RE.test(line) && !/[a-z]{3,}/i.test(line.replace(DATE_RANGE_RE, ""));
}

function finishExperience(header: string[], bullets: string[]): ExperienceItem | null {
  if (header.length === 0 && bullets.length === 0) return null;
  const headerText = header.join(" • ");
  const dateMatch = headerText.match(DATE_RANGE_RE);
  let startDate = "";
  let endDate = "";
  let current = false;
  if (dateMatch) {
    startDate = dateMatch[1].trim();
    endDate = dateMatch[2].trim();
    if (/present|current/i.test(endDate)) {
      current = true;
      endDate = "";
    }
  }
  const cleaned = headerText.replace(DATE_RANGE_RE, "").replace(/\s+[•|,-]\s*$/, "").trim();
  let role = cleaned;
  let company = "";
  const parts = cleaned.split(EXP_SEP_RE);
  if (parts.length >= 2) {
    role = parts[0].trim();
    company = parts.slice(1).join(", ").replace(/•/g, "").trim();
  }
  return {
    id: uid("exp"),
    company: company || (role ? "" : cleaned),
    role,
    location: "",
    startDate,
    endDate,
    current,
    highlights: bullets.length ? bullets : [""],
  };
}

/** Line-driven experience parsing: bullets attach to the current entry. */
function parseExperience(lines: string[]): ExperienceItem[] {
  const out: ExperienceItem[] = [];
  let header: string[] = [];
  let bullets: string[] = [];
  let open = false;
  const flush = () => {
    if (open) {
      const item = finishExperience(header, bullets);
      if (item) out.push(item);
    }
    header = [];
    bullets = [];
    open = false;
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    // Title and dates on separate lines belong to one entry, in either order.
    const splitHeader =
      open &&
      bullets.length === 0 &&
      ((isDateOnly(line) && !DATE_RANGE_RE.test(header.join(" "))) ||
        (header.length === 1 && isDateOnly(header[0]) && !isBullet(line) && !DATE_RANGE_RE.test(line)));
    if (splitHeader) {
      header.push(line);
    } else if (isExperienceHeader(line) || (!open && !isBullet(line))) {
      flush();
      header = [line];
      open = true;
    } else if (isBullet(line)) {
      bullets.push(stripBullet(line));
    } else if (bullets.length === 0) {
      header.push(line);
    } else {
      bullets.push(line);
    }
  }
  flush();
  return out;
}

const INST_RE = /universit|college|institute|school|academy|polytechnic/i;
const DEGREE_RE = /b\.?s|b\.?a|m\.?s|m\.?a|m\.?b\.?a|ph\.?d|bachelor|master|diploma|degree|certificate|associate/i;

function finishEducation(lines: string[]): EducationItem | null {
  const text = lines.map((l) => stripBullet(l).trim()).filter(Boolean);
  if (text.length === 0) return null;
  const joined = text.join(" • ");
  let startDate = "";
  let endDate = "";
  const rangeMatch = joined.match(DATE_RANGE_RE);
  if (rangeMatch) {
    startDate = rangeMatch[1].trim();
    endDate = /present|current/i.test(rangeMatch[2]) ? "" : rangeMatch[2].trim();
  } else {
    const yearMatch = joined.match(/\b(?:19|20)\d{2}\b/);
    if (yearMatch) endDate = yearMatch[0];
  }
  const instIdx = text.findIndex((l) => INST_RE.test(l));
  const institution = (instIdx >= 0 ? text[instIdx] : text[0]).replace(DATE_RANGE_RE, "").trim();
  const degLine = text.find((l, i) => i !== instIdx && DEGREE_RE.test(l));
  let degree = degLine ? degLine.replace(DATE_RANGE_RE, "").trim() : "";
  if (!degree && instIdx !== 0 && text[0] !== institution) {
    degree = text[0].replace(DATE_RANGE_RE, "").trim();
  }
  const usedForDegree = degLine ?? (degree ? text[0] : undefined);
  const details = text
    .filter((l, i) => i !== instIdx && l !== usedForDegree)
    .join(" ")
    .replace(DATE_RANGE_RE, "")
    .trim();
  return {
    id: uid("edu"),
    institution,
    degree,
    field: "",
    startDate,
    endDate,
    details: details || "",
  };
}

/** Line-driven education parsing: new entry starts at an institution line. */
function parseEducation(lines: string[]): EducationItem[] {
  const out: EducationItem[] = [];
  let cur: string[] = [];
  const flush = () => {
    if (cur.length) {
      const item = finishEducation(cur);
      if (item) out.push(item);
    }
    cur = [];
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (INST_RE.test(line) && cur.length) flush();
    cur.push(line);
  }
  flush();
  return out;
}

function parseSkills(lines: string[]): SkillGroup[] {
  const groups: SkillGroup[] = [];
  const loose: string[] = [];
  for (const raw of lines) {
    const line = stripBullet(raw).trim();
    if (!line) continue;
    const catMatch = line.match(/^([A-Za-z0-9 /&+]{2,30}):\s*(.+)$/);
    if (catMatch) {
      const items = catMatch[2]
        .split(/[,;|•]/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (items.length) groups.push({ id: uid("skl"), category: catMatch[1].trim(), items });
    } else {
      loose.push(
        ...line
          .split(/[,;|•]/)
          .map((s) => s.trim())
          .filter(Boolean),
      );
    }
  }
  if (loose.length) {
    groups.push({ id: uid("skl"), category: "Skills", items: Array.from(new Set(loose)) });
  }
  return groups;
}

/** Line-driven projects parsing: bullets attach to the current project. */
function parseProjects(lines: string[]): ProjectItem[] {
  const out: ProjectItem[] = [];
  let header: string[] = [];
  let bullets: string[] = [];
  let open = false;
  const flush = () => {
    if (open && (header.length || bullets.length)) {
      const headerText = header.join(" — ");
      const dateMatch = headerText.match(DATE_RANGE_RE);
      const startDate = dateMatch ? dateMatch[1].trim() : "";
      const endDate = dateMatch && !/present|current/i.test(dateMatch[2]) ? dateMatch[2].trim() : "";
      const cleaned = headerText.replace(DATE_RANGE_RE, "").trim();
      const urlMatch = cleaned.match(URL_RE);
      const url = urlMatch ? urlMatch[0].replace(/[.,;]$/, "") : "";
      const name = cleaned.replace(URL_RE, "").replace(/\s+[—–|·-]\s*$/, "").trim();
      out.push({
        id: uid("prj"),
        name: name || cleaned,
        role: "",
        url,
        startDate,
        endDate,
        highlights: bullets.length ? bullets : [""],
      });
    }
    header = [];
    bullets = [];
    open = false;
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (isBullet(line)) {
      bullets.push(stripBullet(line));
    } else if (!open || bullets.length > 0) {
      flush();
      header = [line];
      open = true;
    } else {
      header.push(line);
    }
  }
  flush();
  return out;
}

/** Each non-empty line becomes a certification; issuer/date split heuristically. */
function parseCertifications(lines: string[]): CertificationItem[] {
  const out: CertificationItem[] = [];
  for (const raw of lines) {
    const line = stripBullet(raw).trim();
    if (!line) continue;
    let date = "";
    const dateMatch = line.match(/\b((?:19|20)\d{2})\b/);
    if (dateMatch) date = dateMatch[1];
    const noDate = line.replace(/\(?\b(?:19|20)\d{2}\b\)?/, "").replace(/[—–,|]\s*$/, "").trim();
    const parts = noDate.split(/\s+[—–|]\s+|,\s+/);
    const name = parts[0].trim();
    const issuer = parts.length > 1 ? parts.slice(1).join(", ").trim() : "";
    if (name) out.push({ id: uid("crt"), name, issuer, date, url: "" });
  }
  return out;
}

/** Main entry: raw extracted text -> structured, fact-grounded CV fragments. */
export function parseCVText(rawText: string): ParsedCV {
  const notes: string[] = [];
  const text = rawText.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ");
  // Compact resumes often put the list on the same line as the heading.
  // Normalise before title detection so the list cannot become a job title.
  const allLines = text.split("\n").flatMap(line => {
    const inline = /^\s*((?:(?:technical|core|key)\s+)?skills)\s*:\s*(\S.*)$/i.exec(line);
    return inline ? [inline[1], inline[2]] : [line];
  });

  const basics: Partial<CVBasics> = {};

  const email = text.match(EMAIL_RE)?.[0];
  if (email) basics.email = email;
  const phone = text.match(PHONE_RE)?.[0]?.trim();
  if (phone && phone.replace(/\D/g, "").length >= 7) basics.phone = phone;
  const links = collectLinks(text);
  if (links.length) basics.links = links;

  const topLines = allLines.map((l) => l.trim()).filter(Boolean).slice(0, 6);
  const nameLine = topLines.find(looksLikeName);
  if (nameLine) {
    basics.fullName = nameLine;
    const idx = topLines.indexOf(nameLine);
    const next = topLines[idx + 1];
    if (
      next &&
      !EMAIL_RE.test(next) &&
      !PHONE_RE.test(next) &&
      next.length <= 60 &&
      !detectHeading(next)
    ) {
      basics.title = next;
    }
  } else {
    notes.push("Could not confidently detect a name — please set it manually.");
  }

  const buckets: Record<Exclude<SectionKind, "other">, string[]> = {
    summary: [],
    experience: [],
    education: [],
    skills: [],
    projects: [],
    certifications: [],
  };
  let current: Exclude<SectionKind, "other"> | null = null;
  for (const line of allLines) {
    const h = detectHeading(line);
    if (h) {
      current = h;
      continue;
    }
    if (current) buckets[current].push(line);
  }

  if (buckets.summary.length) {
    basics.summary = buckets.summary.map((l) => l.trim()).filter(Boolean).join(" ");
  }

  const experience = parseExperience(buckets.experience);
  const education = parseEducation(buckets.education);
  const skills = parseSkills(buckets.skills);
  const projects = parseProjects(buckets.projects);
  const certifications = parseCertifications(buckets.certifications);

  if (!experience.length) notes.push("No experience entries detected under an Experience heading.");
  if (!education.length) notes.push("No education entries detected under an Education heading.");
  if (!skills.length) notes.push("No skills detected under a Skills heading.");

  // Per-field confidence checks (the "check this" review step reads these).
  // The heuristic parser never invents values, but it can mis-split or miss a
  // field it should have found — flag exactly what's uncertain so the review
  // step can point the user at it instead of a silent, lossy import.
  if (!basics.email) notes.push("No email address detected — add one if your CV has one.");
  const noDates = experience.filter((e) => !e.startDate?.trim()).length;
  if (noDates > 0) {
    notes.push(
      `${noDates} experience ${noDates === 1 ? "entry has" : "entries have"} no dates detected — check the date ranges.`,
    );
  }
  const noCompany = experience.filter((e) => !e.company.trim()).length;
  if (noCompany > 0) {
    notes.push(
      `${noCompany} experience ${noCompany === 1 ? "entry" : "entries"} may have the role and company merged — check the split.`,
    );
  }
  const unclearInstitution = education.filter((e) => !INST_RE.test(e.institution)).length;
  if (unclearInstitution > 0) {
    notes.push(
      `${unclearInstitution} education ${unclearInstitution === 1 ? "entry" : "entries"} didn't clearly match a school/institution name — check these.`,
    );
  }

  return { basics, experience, education, skills, projects, certifications, notes };
}

/* --------------------------------------------------------------------------
 * AI-structured import: map a model's JSON object into the same ParsedCV shape.
 *
 * Fact-grounding still holds: the model is instructed (STRUCTURE_SYSTEM) to use
 * ONLY text present in the uploaded document. Here we merely coerce its JSON
 * into typed fragments with fresh ids — no invention, no cross-CV filtering
 * (the uploaded document IS the source of truth for an import).
 * ------------------------------------------------------------------------ */

function s(v: unknown): string {
  return typeof v === "string" ? v : v == null ? "" : String(v);
}
function sArr(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map(s).map((x) => x.trim()).filter(Boolean);
}
function rec(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
}

/** Coerce a model JSON object (STRUCTURE schema) into a ParsedCV. */
export function parsedCVFromModelJSON(obj: Record<string, unknown>): ParsedCV {
  const notes: string[] = [];
  const b = rec(obj.basics);

  const links: Link[] = (Array.isArray(b.links) ? b.links : [])
    .map((l) => rec(l))
    .map((l) => ({ url: s(l.url).trim(), label: s(l.label).trim() }))
    .filter((l) => l.url)
    .map((l) => ({ id: uid("lnk"), label: l.label || "Website", url: l.url }));

  const basics: Partial<CVBasics> = {};
  const fullName = s(b.fullName).trim();
  const title = s(b.title).trim();
  const email = s(b.email).trim();
  const phone = s(b.phone).trim();
  const location = s(b.location).trim();
  const summary = s(b.summary).trim();
  if (fullName) basics.fullName = fullName;
  if (title) basics.title = title;
  if (email) basics.email = email;
  if (phone) basics.phone = phone;
  if (location) basics.location = location;
  if (summary) basics.summary = summary;
  if (links.length) basics.links = links;

  const experience: ExperienceItem[] = (Array.isArray(obj.experience) ? obj.experience : [])
    .map((r) => rec(r))
    .map((e) => ({
      id: uid("exp"),
      company: s(e.company).trim(),
      role: s(e.role).trim(),
      location: s(e.location).trim(),
      startDate: s(e.startDate).trim(),
      endDate: s(e.endDate).trim(),
      current: Boolean(e.current),
      highlights: sArr(e.highlights),
    }))
    .filter((e) => e.company || e.role || e.highlights.length);

  const education: EducationItem[] = (Array.isArray(obj.education) ? obj.education : [])
    .map((r) => rec(r))
    .map((e) => ({
      id: uid("edu"),
      institution: s(e.institution).trim(),
      degree: s(e.degree).trim(),
      field: s(e.field).trim(),
      startDate: s(e.startDate).trim(),
      endDate: s(e.endDate).trim(),
      details: s(e.details).trim(),
    }))
    .filter((e) => e.institution || e.degree);

  const skills: SkillGroup[] = (Array.isArray(obj.skills) ? obj.skills : [])
    .map((r) => rec(r))
    .map((g) => ({ id: uid("skl"), category: s(g.category).trim(), items: sArr(g.items) }))
    .filter((g) => g.items.length);

  const projects: ProjectItem[] = (Array.isArray(obj.projects) ? obj.projects : [])
    .map((r) => rec(r))
    .map((p) => ({
      id: uid("prj"),
      name: s(p.name).trim(),
      role: s(p.role).trim(),
      url: s(p.url).trim(),
      startDate: s(p.startDate).trim(),
      endDate: s(p.endDate).trim(),
      highlights: sArr(p.highlights),
    }))
    .filter((p) => p.name || p.highlights.length);

  const certifications: CertificationItem[] = (Array.isArray(obj.certifications) ? obj.certifications : [])
    .map((r) => rec(r))
    .map((c) => ({
      id: uid("crt"),
      name: s(c.name).trim(),
      issuer: s(c.issuer).trim(),
      date: s(c.date).trim(),
      url: s(c.url).trim(),
    }))
    .filter((c) => c.name);

  if (!basics.fullName) notes.push("The assistant did not return a name — please set it manually.");
  if (!experience.length) notes.push("No experience entries were returned.");
  const noDates = experience.filter((e) => !e.startDate?.trim()).length;
  if (noDates > 0) {
    notes.push(
      `${noDates} experience ${noDates === 1 ? "entry has" : "entries have"} no dates — check the date ranges.`,
    );
  }

  return { basics, experience, education, skills, projects, certifications, notes };
}
