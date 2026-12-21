import { sameCvContent, type CvContent, type RestoreDirection } from "./cvResource";
import { versionChanges } from "./copilotEdits";

export type RevisionCommand = { direction: RestoreDirection; scope?: string };
const normalized = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Restoration is deterministic and never delegated to the model. */
export function revisionCommand(value: string): RevisionCommand | null {
  const text = value.trim().replace(/^(?:(?:please|can you|could you|would you)\s+)+/i, "").replace(/[.!?]+$/, "").trim();
  const complete = /^(undo|redo|revert|roll back)(?:\s+(?:(?:the|my)\s+)?(?:(?:last|previous|most recent)\s+)?(?:edit|edits|change|changes|step|action)(?:\s+(?:you\s+(?:just\s+)?made|just made))?|\s+(?:it|that|what you just did))?$/i.exec(text);
  if (complete) return { direction: complete[1].toLowerCase() === "redo" ? "redo" : "undo" };
  if (/^(?:restore|go back to)\s+(?:the\s+|my\s+)?(?:previous|last)\s+(?:cv|version|draft|saved version)$/i.test(text)) return { direction: "undo" };
  // An explicit final command after a description of the problem is still an
  // instruction to undo the last change, not a request for AI-generated text.
  if (/[,;.]\s*(?:please\s+)?(?:undo|revert|roll back) (?:the |my )?last (?:change|edit|step)$/i.test(text)) return { direction: "undo" };
  const scoped = /^(undo|redo|revert|roll back)\s+(.+)$/i.exec(text);
  if (scoped) {
    const scope = scoped[2].replace(/^(?:(?:the|my|last|previous)\s+)*(?:changes?|edits?)(?:\s+you\s+(?:just\s+)?made)?\s+(?:to|in|on)\s+/i, "");
    return { direction: scoped[1].toLowerCase() === "redo" ? "redo" : "undo", scope };
  }
  return null;
}

/** A named scope may use whole-revision restoration only when exactly that
 * scope changed. Otherwise never undo unrelated fields or older revisions. */
export function revisionScopeMatches(scope: string | undefined, before: CvContent, after: CvContent): boolean {
  if (!scope) return true;
  const name = normalized(scope).replace(/^(?:my|the)\s+/, "").replace(/\s+(?:on|in|of)\s+(?:my|the)\s+(?:cv|resume)$/, "");
  const changes = versionChanges(before.data, after.data).map(c => c.label.toLowerCase());
  if (before.template !== after.template) changes.push("template");
  if (changes.length !== 1) return false;
  const aliases: Record<string, string> = { "work history": "experience", "work experience": "experience", "professional experience": "experience",
    "professional summary": "summary", profile: "summary", title: "headline", "contact details": "contact", layout: "template" };
  if (changes[0] === (aliases[name] ?? name)) {
    // The visible diff omits IDs and some structural details. Prove that all
    // other fields are identical, rather than relying on rendered text alone.
    const section = changes[0];
    const masked = (content: CvContent): CvContent => {
      const { data } = content;
      switch (section) {
        case "template": return { ...content, template: before.template };
        case "headline": return { ...content, data: { ...data, basics: { ...data.basics, title: "" } } };
        case "summary": return { ...content, data: { ...data, basics: { ...data.basics, summary: "" } } };
        case "contact": return { ...content, data: { ...data, basics: { ...before.data.basics, title: data.basics.title, summary: data.basics.summary } } };
        case "experience": case "projects": case "education": case "skills": case "certifications":
          return { ...content, data: { ...data, [section]: [] } };
        case "section order": return { ...content, data: { ...data, order: [] } };
        default: return content;
      }
    };
    return sameCvContent(masked(before), masked(after));
  }
  if (changes[0] !== "experience") return false;
  const company = name.replace(/^experience (?:at|with|for) /, "").replace(/ experience$/, "");
  if (!company || company === name) return false;
  const old = before.data.experience, next = after.data.experience;
  const matching = (e: typeof old[number]) => normalized(e.company) === company;
  if (![...old, ...next].some(matching)) return false;
  // All other experience entries must be exactly unchanged, including order.
  const strip = (content: CvContent) => ({ ...content, data: { ...content.data, experience: content.data.experience.filter(e => !matching(e)) } });
  // Reject ambiguous multiple roles at the same employer or ambiguous duplicate IDs.
  const ids = new Set([...old.filter(matching), ...next.filter(matching)].map(e => e.id));
  return ids.size === 1 && sameCvContent(strip(before), strip(after)) &&
    (old.some(matching) && next.some(matching) ? old.findIndex(matching) === next.findIndex(matching) : true);
}
