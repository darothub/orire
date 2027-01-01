import type { CVData } from "@/lib/cv/schema";
import { cvDataToText } from "@/lib/cv/cvDataToText";
import type { SavedOccTurn } from "@/lib/occ/conversationSave";
import type { TaskGuidance } from "@/lib/ai/taskGuidance";
import { classify, cvTargets, refineScope, type LastResult } from "./copilotTask";
import { resolveBulletScope } from "./scopedRefine";

/**
 * What "do that" or "make it shorter" refers to. It is always the subject of the latest
 * exchange, never an older refine. When that isn't one clear part of the CV, ask.
 */
export type Subject = { scope: ReadonlySet<string>; label: string; source: string; advice: string; hint?: string };
export type FollowUp = { kind: "none" } | { kind: "ask"; message: string; subjects: Subject[] } | { kind: "rewrite"; subject: Subject };

const NONE: FollowUp = { kind: "none" };
const ASK = "Which part of your CV should I rewrite? Nothing has been changed.";
const polite = String.raw`^(?:(?:yes|yeah|yep|ok|okay|sure|please|great|perfect|good|thanks|can you|could you)[\s,.!]+)*`;
const goAhead = new RegExp(polite + String.raw`(?:(?:do|apply|make|implement|use) (?:that|it|this|so|those|these)(?: (?:changes?|edits?|rewrite|suggestions?|improvements?))?(?=$|[\s,.!]*$|,? (?:but|and|for me|please|now|then)\b)|go ahead|go for it|proceed|(?:yes|yeah|yep|sure|ok|okay)(?: please)?[\s.!]*$)`, "i");
const reference = new RegExp(polite + String.raw`(?:make|rewrite|improve|refine|shorten|expand|tighten|rephrase|polish|revise|strengthen|update|change|edit|try)\b.*\b(?:it|that|this|those|these|again)\b`, "i");
const offerLead = /\b(?:i can|i could|i'd|i would|want me to|would you like|if you(?:'d)? (?:want|like)|shall i|should i|happy to)\b/i;
const rewriteVerb = /\b(?:rewrite|rephrase|reword|refine|improve|tighten|shorten|polish|revise|strengthen|sharpen|edit|update|adjust|make (?:it|this|that|the|your))\b/i;
const otherTask = /\b(?:cover[ -]letter|interview|simulat\w*|template|export|download|keywords?|applications?)\b/i;

const plain = (s: string) => s.replaceAll("’", "'").trim();
const refers = (s: string) => goAhead.test(s) || reference.test(s);
export const isGoAhead = (text: string) => text.length <= 300 && goAhead.test(plain(text));

const kindOf = (id: string) => id.split(":")[0];
function describe(cv: CVData, scope: ReadonlySet<string>) {
  // "your experience" reads better than a list of every role.
  const all = (kind: string, count: number) => count > 1 && [...scope].filter(id => id.startsWith(kind)).length === count;
  const jobs = all("exp:", cv.experience.length), projects = all("prj:", cv.projects.length);
  const ids = [...new Set([...scope].map(id => jobs && id.startsWith("exp:") ? "experience" : projects && id.startsWith("prj:") ? "projects" : id))];
  const names = ids.map(id => {
    const i = Number(id.split(":")[1]);
    if (id.startsWith("exp:")) return `your ${[cv.experience[i].role, cv.experience[i].company].filter(Boolean).join(" role at ")}`;
    if (id.startsWith("prj:")) return `your ${cv.projects[i].name} project`;
    return id === "title" ? "your headline" : `your ${id}`;
  });
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
}

/** The parts a user is likely to mean, as choices. */
function likelyParts(cv: CVData): string[] {
  return [...(cv.basics.summary ? ["summary"] : []), ...cv.experience.slice(0, 3).map((_, i) => `exp:${i}`), ...(cv.skills.length ? ["skills"] : [])];
}
function bulletSubjects(cv: CVData, scope: ReadonlySet<string>, advice: string): Subject[] {
  return [...scope].flatMap(id => {
    const [kind, ref] = id.split(":");
    if (kind !== "exp" && kind !== "prj") return [];
    const entry = kind === "exp" ? cv.experience[Number(ref)] : cv.projects[Number(ref)];
    const name = "company" in entry ? entry.company : entry.name;
    return entry.highlights.flatMap((text, i) => {
      const label = `bullet ${i + 1} at ${name}`;
      return text.trim() && resolveBulletScope(cv, label).kind === "bullet" ? [{ scope: new Set([id]), label, source: label, advice, hint: text }] : [];
    });
  }).slice(0, 8);
}

/** The parts of this CV that a recommendation names. Anything the CV doesn't have is left out. */
export function offeredSubject(cv: CVData, targets: readonly string[], source: string, advice: string): Subject | null {
  const found = new Set(targets.flatMap(t => [...cvTargets(cv, t.toLowerCase())]));
  const scope = new Set([...found].filter(id => id === "summary" ? cv.basics.summary : id === "title" ? cv.basics.title : id === "skills" ? cv.skills.length : true));
  // The label, not the user's words, is the source: a bullet mentioned in passing must not narrow it.
  return scope.size ? { scope, label: describe(cv, scope), source: describe(cv, scope), advice: advice.slice(0, 900) } : null;
}
/** One choice for each kind of section in an offer, so the user can take part of it. */
export function subjectParts(cv: CVData, subject: Subject): Subject[] {
  const kinds = [...new Set([...subject.scope].map(kindOf))];
  return kinds.length < 2 ? [] : kinds.map(kind => {
    const scope = new Set([...subject.scope].filter(id => kindOf(id) === kind));
    return { ...subject, scope, label: describe(cv, scope), source: describe(cv, scope) };
  });
}
/** What a recommendation still covers once part of it is done. `rest` is null when nothing is left. */
export type NextStep = { rest: Subject | null; text: string };
export function remaining(cv: CVData, offered: Subject, taken: Subject): Subject | null {
  const scope = new Set([...offered.scope].filter(id => !taken.scope.has(id)));
  return scope.size ? { ...offered, scope, label: describe(cv, scope), source: describe(cv, scope) } : null;
}
/** Copilot said it would edit something. That has to become a real offer, whatever words it used. */
export const promisesEdits = (text: string) => plain(text).split(/(?<=[.!?])\s+/).some(s => offerLead.test(s) && !otherTask.test(s) &&
  /\b(?:propos|rewrit|rephras|reword|refin|improv|tighten|shorten|polish|revis|strengthen|sharpen|edit|updat|adjust|tailor|draft|turn)\w*/i.test(s));

const rewriteRequest = new RegExp(polite + String.raw`(?:refine|rewrite|rephrase|reword|improve|tighten|shorten|trim|polish|revise|strengthen|sharpen|make\b.*\b(?:more|less|better|shorter|clearer|stronger|tighter))\b`, "i");
const isRewriteRequest = (s: string) => s.length <= 300 && rewriteRequest.test(s) && !otherTask.test(s) && !/["“\n]|\d|\b(?:bullet|bulletin|point)/i.test(s);

/** "Improve the summary and tighten the skills": the whole sections the user asked to have rewritten. Nothing they didn't name. */
export function requestedRewrite(cv: CVData, said: string): Subject | null {
  const text = plain(said);
  const ids = isRewriteRequest(text) ? refineScope(cv, { instruction: text }) : undefined;
  if (!ids?.size) return null;
  const scope = new Set([...ids].filter(id => id === "summary" ? cv.basics.summary : id === "title" ? cv.basics.title : id === "skills" ? cv.skills.length : true));
  return scope.size ? { scope, label: describe(cv, scope), source: describe(cv, scope), advice: "" } : null;
}
/** "Improve my CV", with no section named. */
export const requestsWholeCv = (cv: CVData, said: string) => {
  const text = plain(said);
  return isRewriteRequest(text) && /\b(?:cv|resume|résumé)\b/i.test(text) && !refineScope(cv, { instruction: text });
};

const advises = /\b(?:should|could|worth|best place|benefit from|needs?|improv\w*|tighten\w*|strengthen\w*|sharpen\w*|emphasi[sz]e\w*)\b/i;
/** What to offer when Copilot's reply to `said` was no use. `turns` is the conversation before it. */
export function offerToContinue(cv: CVData, said: string, turns: readonly SavedOccTurn[]): Subject | null {
  const asked = requestedRewrite(cv, said);
  if (asked) return asked;
  const text = plain(said);
  // A question or a refusal is not a reason to offer a rewrite.
  if (text.endsWith("?") && !/^(?:can|could|would|will) you\b/i.test(text) || /^(?:no|nope|nah|not|don't|do not|stop|cancel|never|leave|skip)\b/i.test(text)) return null;
  const latest = turns.findLast(t => t.role === "OCC")?.text ?? "";
  if (!promisesEdits(latest) && !advises.test(latest)) return null;
  const before = requestedRewrite(cv, turns.findLast(t => t.role === "you" && t.text !== said)?.text ?? "");
  return offeredSubject(cv, [said], said, latest) ?? (before ? { ...before, advice: latest.slice(0, 900) } : offeredSubject(cv, [latest], said, latest));
}

/** The parts a refine recommendation covers. Sections the user asked for come first. Without named targets, "it" is what the user asked about, then what the answer talks about. */
export function recommendedSubject(cv: CVData, reply: { text: string; offer?: { do: string; targets?: string[] } }, said: string): Subject | null {
  const asked = reply.offer && reply.offer.do !== "refine" ? null : requestedRewrite(cv, said);
  if (asked) return { ...asked, advice: reply.text.slice(0, 900) };
  if (reply.offer?.targets) return offeredSubject(cv, reply.offer.targets, said, reply.text);
  if (reply.offer || !promisesEdits(reply.text)) return null;
  return offeredSubject(cv, [said], said, reply.text) ?? offeredSubject(cv, [reply.text], said, reply.text);
}

/** `turns` is the conversation before `text`. `previous` is the last completed refine, if any. */
export function resolveFollowUp(cv: CVData, text: string, turns: readonly SavedOccTurn[], previous?: LastResult): FollowUp {
  const message = plain(text);
  if (message.length > 300 || !refers(message) || otherTask.test(message) || /["“\n]/.test(message) ||
    /\b(?:cv|resume)\b/i.test(message) || cvTargets(cv, message.toLowerCase()).size) return NONE;

  // The latest thing the user said that stands on its own, and Copilot's answer to the newest message.
  const users = turns.flatMap((t, i) => t.role === "you" ? [i] : []);
  const last = users.at(-1);
  if (last === undefined) return NONE;
  const answer = plain(turns.slice(last + 1).filter(t => t.role === "OCC").map(t => t.text).join(" "));
  const offers = answer.split(/(?<=[.!?])\s+/).filter(s => offerLead.test(s));
  if (goAhead.test(message)) {
    // Only an offer to reword something can be accepted here. Anything else needs interpretation.
    if (!offers.some(s => rewriteVerb.test(s)) || offers.some(s => otherTask.test(s))) return NONE;
  }
  const at = users.findLast(i => !refers(plain(turns[i].text)));
  const advice = answer.slice(0, 900);
  const ask = (ids: readonly string[]): FollowUp => ({ kind: "ask", message: ASK, subjects: ids.slice(0, 5).map(id => {
    const scope = new Set([id]);
    const label = describe(cv, scope);
    return { scope, label, source: label, advice };
  }) });
  if (at === undefined) return ask(likelyParts(cv));
  const source = turns[at].text;
  const intent = classify(source);
  if (!["refine", "review", "default"].includes(intent)) return NONE;
  // Still on the last refine: its own instruction already carries the exact scope or bullet.
  if (previous?.intent === "refine" && previous.instruction.includes(source.trim())) return NONE;

  const asked = intent === "refine" ? refineScope(cv, { instruction: source }) ?? new Set<string>() : cvTargets(cv, plain(source).toLowerCase());
  let scope: ReadonlySet<string> = asked;
  if (!scope.size) {
    if (/\b(?:cv|resume)\b/i.test(source) && !goAhead.test(message)) return NONE;
    scope = cvTargets(cv, offers.join(" ").toLowerCase());
    if (scope.size !== 1) return ask(scope.size ? [...scope] : likelyParts(cv));
  }
  // A question that touches several parts is not a request to rewrite all of them.
  if (intent !== "refine" && new Set([...scope].map(kindOf)).size > 1) return ask([...scope]);
  if (/\b(?:bullet(?: point)?|bulletin)\b(?!s)/i.test(source) && resolveBulletScope(cv, source).kind !== "bullet") {
    const subjects = bulletSubjects(cv, scope, advice);
    return { kind: "ask", subjects, message: `Which bullet should I rewrite? ${subjects.length ? "" : "Name the employer and bullet number. "}Nothing has been changed.` };
  }
  return { kind: "rewrite", subject: { scope, label: describe(cv, scope), source, advice } };
}

/** Copilot's own advice gives direction only. It is never evidence about the candidate. */
export function followUpGuidance(subject: Subject, text: string, previous?: LastResult): TaskGuidance {
  const lead = `Rewrite only ${subject.label}. Change nothing else.`;
  const instruction = [lead, isGoAhead(text) && !/\b(?:but|and)\b/i.test(text) ? "" : `The user asked: ${text.trim()}`,
    subject.advice && `Direction discussed: ${subject.advice}`,
    "Follow that direction only where facts already in this CV support it. Leave out the rest. Do not add figures, responsibilities or achievements."].filter(Boolean).join("\n");
  return previous?.intent === "refine" && previous.instruction.startsWith(lead)
    ? { instruction, previousInstruction: previous.instruction.slice(0, 1000), previousResult: previous.result } : { instruction };
}

/** Figures in a rewritten headline or summary that appear nowhere in the CV. */
export function newFigures(cv: CVData, wording: string): string[] {
  const figures = (s: string) => s.match(/\d+(?:[.,]\d+)*/g) ?? [];
  const known = new Set(figures(cvDataToText(cv)));
  return figures(wording).filter(n => !known.has(n));
}
