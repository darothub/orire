"use client";

import { insertBlankAfter } from "@/lib/cv/highlights";
import { funnel } from "@/lib/analytics/funnel";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  type CVData,
  type ExperienceItem,
  type EducationItem,
  type SkillGroup,
  type ProjectItem,
  type CertificationItem,
  type SectionKey,
  ALL_SECTIONS,
  blankCV,
  emptyExperience,
  emptyEducation,
  emptySkillGroup,
  emptyProject,
  emptyCertification,
} from "@/lib/cv/schema";
import { sampleCV } from "@/lib/cv/sample";
import { placeSkill, type SkillSource } from "@/lib/cv/skillCategory";
import type { ParsedCV } from "@/lib/ingest/parse";

type BasicsPatch = Partial<CVData["basics"]>;
export type ImportMode = "replace" | "merge";

/**
 * Choose which skill group a suggested skill should be added to.
 * Suggested skills come from a target role, so they belong in a general
 * skills group — never a specialised one like "Languages" or "Interests".
 * Returns the index of the best-fitting group (defaults to the first).
 */
export function pickSkillGroupIndex(groups: { category: string }[]): number {
  const GENERAL = ["skill", "technical", "technolog", "tool", "core", "competenc", "stack", "expertise", "proficienc"];
  const EXCLUDE = ["language", "interest", "hobby", "hobbies", "reference", "award", "publication", "volunteer"];
  const cat = (g: { category: string }) => g.category.trim().toLowerCase();
  const general = groups.findIndex((g) => !cat(g) || GENERAL.some((k) => cat(g).includes(k)));
  if (general !== -1) return general;
  const notExcluded = groups.findIndex((g) => !EXCLUDE.some((k) => cat(g).includes(k)));
  return notExcluded !== -1 ? notExcluded : 0;
}


interface CVState {
  cv: CVData;
  activeTemplate: string;
  /** Snapshot of the CV before the first AI refinement — the "initial" for rating (req 16). */
  baseline: CVData | null;
  /** True once the user brings in a real CV (upload / rebrand / refine / cloud).
   *  Rating stays at zero until this flips (req: no score before first upload). */
  started: boolean;
  /** In-memory cloud editor binding; undefined means not yet loaded. */
  cloudBinding: { id: string; updatedAt: string } | null | undefined;

  setBasics: (patch: BasicsPatch) => void;

  addExperience: () => void;
  updateExperience: (id: string, patch: Partial<ExperienceItem>) => void;
  removeExperience: (id: string) => void;
  setHighlight: (expId: string, index: number, value: string) => void;
  addHighlight: (expId: string) => void;
  /** Insert an empty highlight right after `index` (Enter in live edit). */
  insertHighlight: (expId: string, index: number) => void;
  removeHighlight: (expId: string, index: number) => void;

  addEducation: () => void;
  updateEducation: (id: string, patch: Partial<EducationItem>) => void;
  removeEducation: (id: string) => void;

  addSkillGroup: () => void;
  updateSkillGroup: (id: string, patch: Partial<SkillGroup>) => void;
  removeSkillGroup: (id: string) => void;

  addProject: () => void;
  updateProject: (id: string, patch: Partial<ProjectItem>) => void;
  removeProject: (id: string) => void;
  setProjectHighlight: (prjId: string, index: number, value: string) => void;
  addProjectHighlight: (prjId: string) => void;
  insertProjectHighlight: (prjId: string, index: number) => void;
  removeProjectHighlight: (prjId: string, index: number) => void;

  addCertification: () => void;
  updateCertification: (id: string, patch: Partial<CertificationItem>) => void;
  removeCertification: (id: string) => void;

  setTemplate: (id: string) => void;
  /** Gallery preview: switch template AND swap in its showcase persona, without
   *  marking the document as started (used before any real CV is loaded). */
  previewTemplate: (id: string, cv: CVData) => void;
  setOrder: (order: CVData["order"]) => void;
  toggleSection: (key: SectionKey) => void;
  /** Drag-to-reorder within a section (req 17). */
  setExperience: (next: ExperienceItem[]) => void;
  setEducation: (next: EducationItem[]) => void;
  setSkills: (next: SkillGroup[]) => void;
  /** Suggested skills (e.g. from the ideal-match gap) — never auto-applied. */
  skillSuggestions: string[];
  /** Skills the user dismissed — persisted so they don't reappear next simulate. */
  ignoredSkills: string[];
  /** Ideal-match skill groups the suggestions came from; decides each skill's category. Not persisted. */
  skillSource: SkillSource[];
  setSkillSuggestions: (list: string[], source?: SkillSource[]) => void;
  acceptSkillSuggestion: (skill: string) => void;
  dismissSkillSuggestion: (skill: string) => void;
  clearSkillSuggestions: () => void;
  /** Remove a skill from every group (accepting a "suggested for removal"). */
  removeSkill: (skill: string) => void;
  /** Put a removed skill back into its category, recreating the group if it was dropped. */
  restoreSkill: (skill: string, category: string) => void;
  clearIgnoredSkills: () => void;
  /** Reveal/seed a section the ideal has (one empty item so it shows in the editor). */
  addSuggestedSection: (key: SectionKey) => void;
  setProjects: (next: ProjectItem[]) => void;
  setCertifications: (next: CertificationItem[]) => void;
  setHighlights: (expId: string, next: string[]) => void;
  setProjectHighlights: (prjId: string, next: string[]) => void;
  applyImport: (parsed: ParsedCV, mode: ImportMode) => void;
  /** Replace CV content with an AI-refined, fact-grounded result. */
  applyRefinedCV: (next: CVData) => void;
  /** Load a saved CV snapshot (e.g. from export History) without touching the
   *  rating baseline. */
  loadCV: (next: CVData) => void;
  /** Replace the full working document from a saved cloud copy. */
  hydrateFromCloud: (d: { cv: CVData; template: string; baseline: CVData | null; binding?: { id: string; updatedAt: string } }) => void;
  /** Manually snapshot the current CV as the initial baseline for rating. */
  captureBaseline: () => void;
  /** Set the initial baseline explicitly (e.g. the uploaded original). */
  setBaseline: (cv: CVData) => void;
  /** Forget the stored baseline. */
  clearBaseline: () => void;
  /** Begin the from-scratch creator: an empty CV, marked as started. */
  startBlank: () => void;
  reset: () => void;
}

export const useCVStore = create<CVState>()(
  persist(
    (set) => ({
      cv: sampleCV,
      activeTemplate: "aurora",
      baseline: null,
      started: false,
      cloudBinding: undefined,
      skillSuggestions: [],
      skillSource: [],
      ignoredSkills: [],

      setBasics: (patch) =>
        set((s) => ({ cv: { ...s.cv, basics: { ...s.cv.basics, ...patch } }, started: true })),

      addExperience: () =>
        set((s) => ({ cv: { ...s.cv, experience: [...s.cv.experience, emptyExperience()] } })),
      updateExperience: (id, patch) =>
        set((s) => ({
          cv: {
            ...s.cv,
            experience: s.cv.experience.map((e) => (e.id === id ? { ...e, ...patch } : e)),
          },
        })),
      removeExperience: (id) =>
        set((s) => ({ cv: { ...s.cv, experience: s.cv.experience.filter((e) => e.id !== id) } })),
      setHighlight: (expId, index, value) =>
        set((s) => ({
          cv: {
            ...s.cv,
            experience: s.cv.experience.map((e) =>
              e.id === expId
                ? { ...e, highlights: e.highlights.map((h, i) => (i === index ? value : h)) }
                : e,
            ),
          },
        })),
      addHighlight: (expId) =>
        set((s) => ({
          cv: {
            ...s.cv,
            experience: s.cv.experience.map((e) =>
              e.id === expId ? { ...e, highlights: [...e.highlights, ""] } : e,
            ),
          },
        })),
      insertHighlight: (expId, index) =>
        set((s) => ({
          cv: {
            ...s.cv,
            experience: s.cv.experience.map((e) =>
              e.id === expId ? { ...e, highlights: insertBlankAfter(e.highlights, index) } : e,
            ),
          },
        })),
      removeHighlight: (expId, index) =>
        set((s) => ({
          cv: {
            ...s.cv,
            experience: s.cv.experience.map((e) =>
              e.id === expId
                ? { ...e, highlights: e.highlights.filter((_, i) => i !== index) }
                : e,
            ),
          },
        })),

      addEducation: () =>
        set((s) => ({ cv: { ...s.cv, education: [...s.cv.education, emptyEducation()] } })),
      updateEducation: (id, patch) =>
        set((s) => ({
          cv: {
            ...s.cv,
            education: s.cv.education.map((e) => (e.id === id ? { ...e, ...patch } : e)),
          },
        })),
      removeEducation: (id) =>
        set((s) => ({ cv: { ...s.cv, education: s.cv.education.filter((e) => e.id !== id) } })),

      addSkillGroup: () =>
        set((s) => ({ cv: { ...s.cv, skills: [...s.cv.skills, emptySkillGroup()] } })),
      updateSkillGroup: (id, patch) =>
        set((s) => ({
          cv: {
            ...s.cv,
            skills: s.cv.skills.map((g) => (g.id === id ? { ...g, ...patch } : g)),
          },
        })),
      removeSkillGroup: (id) =>
        set((s) => ({ cv: { ...s.cv, skills: s.cv.skills.filter((g) => g.id !== id) } })),

      addProject: () =>
        set((s) => ({ cv: { ...s.cv, projects: [...s.cv.projects, emptyProject()] } })),
      updateProject: (id, patch) =>
        set((s) => ({
          cv: {
            ...s.cv,
            projects: s.cv.projects.map((p) => (p.id === id ? { ...p, ...patch } : p)),
          },
        })),
      removeProject: (id) =>
        set((s) => ({ cv: { ...s.cv, projects: s.cv.projects.filter((p) => p.id !== id) } })),
      setProjectHighlight: (prjId, index, value) =>
        set((s) => ({
          cv: {
            ...s.cv,
            projects: s.cv.projects.map((p) =>
              p.id === prjId
                ? { ...p, highlights: p.highlights.map((h, i) => (i === index ? value : h)) }
                : p,
            ),
          },
        })),
      addProjectHighlight: (prjId) =>
        set((s) => ({
          cv: {
            ...s.cv,
            projects: s.cv.projects.map((p) =>
              p.id === prjId ? { ...p, highlights: [...p.highlights, ""] } : p,
            ),
          },
        })),
      insertProjectHighlight: (prjId, index) =>
        set((s) => ({
          cv: {
            ...s.cv,
            projects: s.cv.projects.map((p) =>
              p.id === prjId ? { ...p, highlights: insertBlankAfter(p.highlights, index) } : p,
            ),
          },
        })),
      removeProjectHighlight: (prjId, index) =>
        set((s) => ({
          cv: {
            ...s.cv,
            projects: s.cv.projects.map((p) =>
              p.id === prjId
                ? { ...p, highlights: p.highlights.filter((_, i) => i !== index) }
                : p,
            ),
          },
        })),

      addCertification: () =>
        set((s) => ({
          cv: { ...s.cv, certifications: [...s.cv.certifications, emptyCertification()] },
        })),
      updateCertification: (id, patch) =>
        set((s) => ({
          cv: {
            ...s.cv,
            certifications: s.cv.certifications.map((c) =>
              c.id === id ? { ...c, ...patch } : c,
            ),
          },
        })),
      removeCertification: (id) =>
        set((s) => ({
          cv: { ...s.cv, certifications: s.cv.certifications.filter((c) => c.id !== id) },
        })),

      setTemplate: (id) => {
        set({ activeTemplate: id });
        funnel.templateChosen(id);
      },
      previewTemplate: (id, cv) => set({ activeTemplate: id, cv }),
      setOrder: (order) => set((s) => ({ cv: { ...s.cv, order } })),

      setExperience: (next) => set((s) => ({ cv: { ...s.cv, experience: next } })),
      setEducation: (next) => set((s) => ({ cv: { ...s.cv, education: next } })),
      setSkills: (next) => set((s) => ({ cv: { ...s.cv, skills: next } })),
      setSkillSuggestions: (list, source) =>
        set((s) => {
          const have = new Set(s.cv.skills.flatMap((g) => g.items.map((i) => i.toLowerCase())));
          const ignored = new Set(s.ignoredSkills.map((i) => i.toLowerCase()));
          const seen = new Set<string>();
          const cleaned = list
            .map((x) => x.trim())
            .filter((x) => x && !have.has(x.toLowerCase()) && !ignored.has(x.toLowerCase()))
            .filter((x) => {
              const k = x.toLowerCase();
              if (seen.has(k)) return false;
              seen.add(k);
              return true;
            });
          return { skillSuggestions: cleaned, skillSource: source ?? s.skillSource };
        }),
      acceptSkillSuggestion: (skill) =>
        set((s) => {
          const value = skill.trim();
          if (!value) return {};
          const exists = s.cv.skills.some((g) => g.items.some((i) => i.toLowerCase() === value.toLowerCase()));
          const placement = exists ? null : placeSkill(s.cv.skills, s.skillSource, value);
          let nextSkills = s.cv.skills;
          if (!exists && placement) {
            nextSkills = placement.groupId
              ? s.cv.skills.map((g) => (g.id === placement.groupId ? { ...g, items: [...g.items, value] } : g))
              : [...s.cv.skills, { ...emptySkillGroup(), category: placement.category, items: [value] }];
          } else if (!exists) {
            const groups = s.cv.skills.length ? s.cv.skills : [{ ...emptySkillGroup(), category: "Skills" }];
            const targetIdx = pickSkillGroupIndex(groups);
            nextSkills = groups.map((g, idx) => (idx === targetIdx ? { ...g, items: [...g.items, value] } : g));
          }
          const order = s.cv.order.includes("skills") ? s.cv.order : [...s.cv.order, "skills" as SectionKey];
          return {
            cv: { ...s.cv, skills: nextSkills, order },
            skillSuggestions: s.skillSuggestions.filter((x) => x.toLowerCase() !== value.toLowerCase()),
          };
        }),
      dismissSkillSuggestion: (skill) =>
        set((s) => {
          const k = skill.toLowerCase();
          const already = s.ignoredSkills.some((x) => x.toLowerCase() === k);
          return {
            skillSuggestions: s.skillSuggestions.filter((x) => x.toLowerCase() !== k),
            ignoredSkills: already ? s.ignoredSkills : [...s.ignoredSkills, skill.trim()],
          };
        }),
      removeSkill: (skill) =>
        set((s) => {
          const k = skill.trim().toLowerCase();
          return {
            cv: {
              ...s.cv,
              skills: s.cv.skills
                .map((g) => ({ ...g, items: g.items.filter((i) => i.trim().toLowerCase() !== k) }))
                .filter((g, i) => g.items.length > 0 || s.cv.skills[i].items.length === 0),
            },
          };
        }),
      restoreSkill: (skill, category) =>
        set((s) => {
          const value = skill.trim();
          if (!value || s.cv.skills.some((g) => g.items.some((i) => i.trim().toLowerCase() === value.toLowerCase()))) return {};
          const cat = category.trim().toLowerCase();
          const home = s.cv.skills.find((g) => g.category.trim().toLowerCase() === cat);
          const skills = home
            ? s.cv.skills.map((g) => (g === home ? { ...g, items: [...g.items, value] } : g))
            : [...s.cv.skills, { ...emptySkillGroup(), category, items: [value] }];
          return { cv: { ...s.cv, skills } };
        }),
      clearSkillSuggestions: () =>
        set((s) => {
          const existing = new Set(s.ignoredSkills.map((x) => x.toLowerCase()));
          const add = s.skillSuggestions.filter((x) => !existing.has(x.toLowerCase()));
          return { skillSuggestions: [], ignoredSkills: [...s.ignoredSkills, ...add] };
        }),
      clearIgnoredSkills: () => set({ ignoredSkills: [] }),
      addSuggestedSection: (key) =>
        set((s) => {
          const order = s.cv.order.includes(key) ? s.cv.order : [...s.cv.order, key];
          const cv = { ...s.cv, order };
          if (key === "experience" && cv.experience.length === 0) cv.experience = [emptyExperience()];
          if (key === "education" && cv.education.length === 0) cv.education = [emptyEducation()];
          if (key === "skills" && cv.skills.length === 0) cv.skills = [emptySkillGroup()];
          if (key === "projects" && cv.projects.length === 0) cv.projects = [emptyProject()];
          if (key === "certifications" && cv.certifications.length === 0) cv.certifications = [emptyCertification()];
          return { cv };
        }),
      setProjects: (next) => set((s) => ({ cv: { ...s.cv, projects: next } })),
      setCertifications: (next) => set((s) => ({ cv: { ...s.cv, certifications: next } })),
      setHighlights: (expId, next) =>
        set((s) => ({
          cv: {
            ...s.cv,
            experience: s.cv.experience.map((e) => (e.id === expId ? { ...e, highlights: next } : e)),
          },
        })),
      setProjectHighlights: (prjId, next) =>
        set((s) => ({
          cv: {
            ...s.cv,
            projects: s.cv.projects.map((p) => (p.id === prjId ? { ...p, highlights: next } : p)),
          },
        })),
      toggleSection: (key) =>
        set((s) => {
          const present = s.cv.order.includes(key);
          if (present) {
            return { cv: { ...s.cv, order: s.cv.order.filter((k) => k !== key) } };
          }
          // Re-insert at its canonical position so placement stays sensible.
          const canonicalIdx = ALL_SECTIONS.indexOf(key);
          const next = [...s.cv.order];
          let insertAt = next.length;
          for (let i = 0; i < next.length; i++) {
            if (ALL_SECTIONS.indexOf(next[i]) > canonicalIdx) {
              insertAt = i;
              break;
            }
          }
          next.splice(insertAt, 0, key);
          return { cv: { ...s.cv, order: next } };
        }),

      applyImport: (parsed, mode) =>
        set((s) => {
          const p = parsed.basics;
          if (mode === "replace") {
            return {
              cv: {
                ...s.cv,
                basics: {
                  fullName: p.fullName ?? "",
                  title: p.title ?? "",
                  email: p.email ?? "",
                  phone: p.phone ?? "",
                  location: p.location ?? "",
                  summary: p.summary ?? "",
                  links: p.links ?? [],
                },
                experience: parsed.experience,
                education: parsed.education,
                skills: parsed.skills,
                projects: parsed.projects ?? [],
                certifications: parsed.certifications ?? [],
              },
            };
          }
          // merge: only fill empty basics fields; append list items.
          const b = s.cv.basics;
          return {
            cv: {
              ...s.cv,
              basics: {
                fullName: b.fullName || p.fullName || "",
                title: b.title || p.title || "",
                email: b.email || p.email || "",
                phone: b.phone || p.phone || "",
                location: b.location || p.location || "",
                summary: b.summary || p.summary || "",
                links: b.links.length ? b.links : p.links ?? [],
              },
              experience: [...s.cv.experience, ...parsed.experience],
              education: [...s.cv.education, ...parsed.education],
              skills: [...s.cv.skills, ...parsed.skills],
              projects: [...s.cv.projects, ...(parsed.projects ?? [])],
              certifications: [...s.cv.certifications, ...(parsed.certifications ?? [])],
            },
          };
        }),

      // Capture the pre-refine CV as the baseline the first time AI is applied,
      // so the final result can be rated against where the user started (req 16).
      applyRefinedCV: (next) =>
        set((s) => ({ cv: next, baseline: s.baseline ?? s.cv, started: true })),

      loadCV: (next) => set({ cv: next, started: true }),

      hydrateFromCloud: ({ cv, template, baseline, binding }) =>
        set({ cv, activeTemplate: template, baseline, started: true, cloudBinding: binding }),

      captureBaseline: () => set((s) => ({ baseline: s.cv, started: true })),
      setBaseline: (cv) => set({ baseline: cv, started: true }),
      clearBaseline: () => set({ baseline: null }),

      startBlank: () => set({ cv: blankCV(), activeTemplate: "aurora", baseline: null, started: true, skillSuggestions: [], skillSource: [], ignoredSkills: [] }),
      reset: () => set({ cloudBinding: undefined, cv: sampleCV, activeTemplate: "aurora", baseline: null, started: false, skillSuggestions: [], skillSource: [], ignoredSkills: [] }),
    }),
    {
      // Anonymous default; StorageScope rebinds to `orire-cv:u:<id>:v1` on sign-in.
      name: "orire-cv:anon:v1",
      version: 2,
      partialize: (s) => ({ cv: s.cv, activeTemplate: s.activeTemplate, baseline: s.baseline, started: s.started, ignoredSkills: s.ignoredSkills }),
      migrate: (persisted, version) => {
        const st = persisted as { cv?: Partial<CVData> } | undefined;
        if (st?.cv && version < 2) {
          const cv = st.cv as CVData;
          cv.projects = cv.projects ?? [];
          cv.certifications = cv.certifications ?? [];
          const order: SectionKey[] = Array.isArray(cv.order) ? [...cv.order] : [];
          for (const k of ALL_SECTIONS) if (!order.includes(k)) order.push(k);
          cv.order = order;
        }
        return st as unknown;
      },
    },
  ),
);
