import { classify } from "./copilotTask";

const TITLE_MAX = 60;
const shorten = (text: string, max: number) => {
  const line = text.replace(/\s+/g, " ").trim();
  if (line.length <= max) return line;
  const cut = line.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return (space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.–-]+$/, "") + "…";
};

/** The role a job description names, when it says so plainly. A guess is worse than no role. */
export function roleFromJob(description: string): string | null {
  const text = description.trim();
  if (!text) return null;
  const first = text.split(/\r?\n/)[0].replace(/^(?:job title|title|role|position)\s*:\s*/i, "").trim();
  if (text.includes("\n") && first.length >= 3 && first.length <= 60 && !/[.!?:]$/.test(first) &&
      !/^(?:about|overview|job description|description|company|who we are|the role)\b/i.test(first)) return first;
  const named = /\b(?:hiring|looking for|seeking|recruiting)\s+(?:for\s+)?(?:an?\s+|our\s+(?:next\s+)?|the\s+)?([A-Za-z][^.,;:\n]{2,60}?)(?=\s+(?:to|with|who|for|at|in|that|on|and)\b|[.,;:\n]|$)/i.exec(text);
  return named ? named[1].trim().replace(/^./, c => c.toUpperCase()) : null;
}

/**
 * A readable title that no other listed chat has. A short stock request ("Refine my CV") says little by
 * itself, so it also names the role. Titles that still match get a number.
 */
export function chatTitle(request: string, description: string, taken: string[]): string {
  const stock = request.trim().split(/\s+/).length <= 5 && classify(request) !== "default";
  const role = stock ? roleFromJob(description) : null;
  const base = role ? `${shorten(request, 30)} · ${shorten(role, 28)}` : shorten(request, 48);
  const used = new Set(taken.map(t => t.trim().toLowerCase()));
  let title = base;
  for (let n = 2; used.has(title.toLowerCase()); n++) title = `${base} (${n})`;
  return title.slice(0, TITLE_MAX + 10);
}
