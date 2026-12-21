import { sameCvContent, type CvContent } from "./cvResource";

/**
 * Restore selected top-level CV sections from a saved snapshot, preserving all
 * other current sections. The caller must enforce ownership, version and
 * transaction checks before persisting the result.
 */
export function selectiveRevisionContent(
  current: CvContent,
  snapshot: CvContent,
  sections: readonly string[],
): CvContent | null {
  const allowed = new Set(["basics", "experience", "education", "skills", "projects", "certifications", "order", "template"]);
  if (!sections.length || new Set(sections).size !== sections.length || sections.some(section => !allowed.has(section))) return null;
  const data = { ...current.data };
  for (const section of sections) {
    if (section === "template") continue;
    switch (section) {
      case "basics": data.basics = structuredClone(snapshot.data.basics); break;
      case "experience": data.experience = structuredClone(snapshot.data.experience); break;
      case "education": data.education = structuredClone(snapshot.data.education); break;
      case "skills": data.skills = structuredClone(snapshot.data.skills); break;
      case "projects": data.projects = structuredClone(snapshot.data.projects); break;
      case "certifications": data.certifications = structuredClone(snapshot.data.certifications); break;
      case "order": data.order = [...snapshot.data.order]; break;
    }
  }
  const result = { data, template: sections.includes("template") ? snapshot.template : current.template };
  return sameCvContent(result, current) ? null : result;
}
