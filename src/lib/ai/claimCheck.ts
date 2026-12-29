/**
 * orire — marks proposed changes whose claims the CV does not support.
 *
 * factGround() keeps employers, dates and skills honest, but a rewritten bullet
 * can still gain a figure, borrow one from another job, or promote the candidate
 * ("Led a team"). Those cannot be judged automatically, so they are flagged and
 * left out until the user accepts them. No flag is not proof that a claim is true.
 */
import { cvDataToText } from "@/lib/cv/cvDataToText";
import type { CVData } from "@/lib/cv/schema";
import type { CvChange } from "./cvDiff";

/** Standalone figures. "EC2" and "OAuth2" are names, and "1,000" equals "1000". */
export const figuresIn = (text: string): string[] =>
  Array.from(text.matchAll(/(?<![\p{L}\d])\d+(?:[.,]\d+)*/gu), m => m[0].replace(/,(?=\d{3}(?!\d))/g, ""));

/** Claims of seniority or recognition. Words in one group support each other. */
const CLAIMS = [
  /\b(?:led|lead|leads|leading|leadership|headed|spearhead\w*)\b/i,
  /\b(?:managed|manages|managing|manager|supervis\w+|mentor\w*|coached|hired|recruited)\b/i,
  /\b(?:owned|owns|owner|ownership|(?:co-?)?found(?:ed|er))\b/i,
  /\b(?:award\w*|certified|patent\w*|promoted)\b/i,
  /\bstrateg\w+/i,
  /\b(?:doubled|tripled|quadrupled|halved)\b/i,
];

function entryText(cv: CVData, id: string): string | null {
  const [kind, index] = id.split(":");
  const entry = kind === "exp" ? cv.experience[Number(index)] : kind === "prj" ? cv.projects[Number(index)] : undefined;
  if (!entry) return null;
  return [entry.role, entry.startDate, entry.endDate, "company" in entry ? entry.company : entry.name, ...entry.highlights].filter(Boolean).join("\n");
}

/**
 * Adds `flags` to changes that need the user's own check. `confirmed` is text the
 * user typed for this request, never Copilot's advice or the job description.
 */
export function flagClaims(before: CVData, changes: CvChange[], confirmed = ""): CvChange[] {
  const whole = cvDataToText(before);
  const inCv = new Set(figuresIn(whole));
  const typed = figuresIn(confirmed);
  const skills = before.skills.flatMap(group => group.items).join("\n");
  return changes.map(change => {
    if (change.kind === "skills") return change;
    const entry = entryText(before, change.id);
    const source = entry ?? whole;
    const known = new Set([...figuresIn(`${source}\n${skills}`), ...typed]);
    const wording = change.after.join("\n");
    const added = [...new Set(figuresIn(wording))].filter(n => !known.has(n));
    const missing = added.filter(n => !inCv.has(n)), moved = added.filter(n => inCv.has(n));
    const words = CLAIMS.flatMap(claim => {
      const found = wording.match(claim)?.[0];
      return found && !claim.test(`${source}\n${confirmed}`) ? [`“${found}”`] : [];
    });
    const flags = [
      missing.length ? `Not in your CV: ${missing.join(", ")}.` : "",
      moved.length ? `From another part of your CV: ${moved.join(", ")}.` : "",
      words.length ? `New claim: ${words.join(", ")}.` : "",
    ].filter(Boolean);
    return flags.length ? { ...change, flags } : change;
  });
}

/** Flagged changes start as skipped, so applying everything never includes them. */
export const flaggedIds = (changes: CvChange[]): Set<string> => new Set(changes.filter(c => c.flags?.length).map(c => c.id));
export const flaggedNumbers = (changes: CvChange[]): Set<number> => new Set(changes.flatMap((c, i) => c.flags?.length ? [i + 1] : []));
