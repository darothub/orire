import { RESULT_MAX, type TaskGuidance } from "@/lib/ai/taskGuidance";
import type { ChatIntent } from "@/lib/occ/chat";
import type { CVData } from "@/lib/cv/schema";
import { CHAT_ACTION_LABEL } from "./copilot";

export type Intent = ChatIntent | "template" | "save" | "library" | "export" | "applications" | "default";
export type AttachmentKind = "cv" | "job";

const quoted = `["“]([^"”]{1,600})["”]`;
const swapPatterns = [
  { re: new RegExp(`\\b(?:include|say|read|use|show|have|state|mention|contain)\\s*:?\\s*${quoted}\\s*,?\\s+(?:instead of|rather than|in place of)\\s*:?\\s*${quoted}`, "i"), from: 2, to: 1 },
  { re: new RegExp(`\\b(?:replace|swap|change|update|edit)\\s+(?:the\\s+(?:words?|phrase|text|part)\\s+)?${quoted}\\s+(?:with|for|to)\\s+${quoted}`, "i"), from: 1, to: 2 },
];

/** "include \"new\" instead of \"old\"" or "replace \"old\" with \"new\"". */
export function quotedReplacement(text: string): { from: string; to: string } | null {
  if (/\b(?:do not|don't|never)\s+(?:replace|swap|change|update|edit|include|say|use)\b/i.test(text)) return null;
  for (const { re, from, to } of swapPatterns) {
    const match = re.exec(text);
    if (match) return { from: match[from].trim(), to: match[to].trim() };
  }
  return null;
}

export function studioRequest(text: string) {
  const input = text.trim().replace(/^(?:please |can you |could you )/i, "");
  const edit = /^(?:set|change|update|replace)\s+((?:(?:my|the|this|current|cv|professional|studio)\s+)*)(summary|headline|title|job description|jd)(?:\s+(?:to|with)\s+|:\s*)([\s\S]+)$/i.exec(input);
  if (edit) {
    const field = edit[2].toLowerCase();
    const source = /\bstudio\b/i.test(edit[1]) ? "studio" : "conversation";
    return { kind: "write", source, field: /^(jd|job description)$/.test(field) ? "job" : field === "summary" ? "summary" : "title", value: edit[3].trim() } as const;
  }
  if (/^(?:what|which|where)\b.*\b(?:screen|page|tab|tool)\b/i.test(input)) return { kind: "location" } as const;
  const read = /^(?:read|show|display|list|what(?:'s| is| are))\s+((?:(?:me|my|the|this|current|active|studio|professional|cv)\s+)*)(summary|headline|title|skills|experience|education|projects|certifications|cv|resume|job description|jd|screen|page|tab)(?:\s+(say|on screen|in studio))?[?.!]*$/i.exec(input);
  if (!read) return null;
  const field = read[2].toLowerCase();
  const source = /\bstudio\b/i.test(read[1]) || read[3]?.toLowerCase() === "in studio" ? "studio" : "conversation";
  return { kind: "read", source, field: /^(jd|job description)$/.test(field) ? "job" : /^(screen|page|tab)$/.test(field) ? "screen" : field } as const;
}

/** Never prompt for an attached CV just because Studio also has a CV.
 * An explicit Studio selection still uses the existing replacement confirmation. */
export function shouldChooseCv(input: {
  needsCv: boolean; attached: boolean; studioAvailable: boolean;
  confirmed: boolean; explicitStudio: boolean; linkedStudio: boolean;
}): boolean {
  return !input.confirmed && input.needsCv && input.studioAvailable &&
    (!input.attached || (input.explicitStudio && !input.linkedStudio));
}

/** Read the conversation's JD first. A missing temporary attachment must
 * not fall back to a different role after the conversation is reopened. */
export function jobReadContext(attached: string, studio: string, explicitStudio: boolean, temporary: boolean) {
  if (explicitStudio) return { title: "Studio job description", text: studio };
  if (attached.trim().length >= 30) return { title: "Attached job description", text: attached };
  return temporary
    ? { title: "Attached job description", text: "" }
    : { title: "Studio job description", text: studio };
}

/** Resolve in collection order. A general interview needs neither document. */
export function missingDocument(intent: Intent, cvReady: boolean, roleReady: boolean): AttachmentKind | null {
  const targeted = intent === "simulate" || intent === "match" || intent === "cover";
  if (!cvReady && (targeted || intent === "review" || intent === "refine")) return "cv";
  return targeted && !roleReady ? "job" : null;
}

export type LastResult = { intent: ChatIntent; instruction: string; result: string; cv: string; description: string };

export function guidanceFor(intent: ChatIntent, text: string, last?: LastResult): TaskGuidance | undefined {
  const instruction = text.trim();
  if (!instruction || instruction === CHAT_ACTION_LABEL[intent]) return undefined;
  if (intent === "simulate" && /^(?:please )?simulate(?: my| the)?(?: fit)?[.!?]?$/i.test(instruction)) return undefined;
  if (last?.intent !== intent || /\b(start over|from scratch|new request)\b/i.test(instruction)) return { instruction };
  return { instruction, previousInstruction: last.instruction, previousResult: last.result.slice(0, RESULT_MAX) };
}

/** Inline user-confirmed facts are instruction payload, not a pasted JD/CV. */
export function isEvidenceDraftCommand(text: string): boolean {
  return /^(?:(?:please|can you|could you)\s+)?(?:draft|generate|suggest|write|create|add|append|insert)\s+(?:(?:a|new|another)\s+)*(?:bullet(?: point|in)?|achievement)\b/i.test(text.trim());
}

const bulletAsk = /^(?:(?:i(?:'d| would)?\s+(?:like|want|need)\s+(?:you\s+)?to|please|can you|could you|would you|help me|let's)\s+)*(?:review|compare|check|critique|assess|evaluate|choose|pick|select|rank|merge|combine|change|update|edit|improve|rewrite|revise|refine|rephrase|replace|add|include|strengthen|shorten)\b.*\b(?:bullet(?:\s+point)?s?|bulletins?|achievements?|highlights?|entr(?:y|ies))\b/i;

/**
 * The opening line of a request about CV bullets that carries its own material, such as
 * "Compare the bullets under Acme with the new ones below" followed by those bullets. What
 * follows is part of the request, never a document to attach. Null for anything else.
 */
export function requestWithBullets(text: string): string | null {
  const [first, ...rest] = text.trim().split(/\r?\n/);
  const ask = first.trim();
  if (!rest.some(line => line.trim()) || !bulletAsk.test(ask.replaceAll("’", "'"))) return null;
  return /\b(?:job|jd|posting|vacancy|advert)\b/i.test(ask) ? null : ask;
}

// General questions and ambiguous requests go to conversational chat.
export function classify(text: string, previous?: ChatIntent): Intent {
  // Pasted bullets can mention "simulation" or "projects". Only the request itself names the task.
  const ask = quotedReplacement(text) ? null : requestWithBullets(text);
  if (ask) return classify(ask, previous);
  const t = text.trim().toLowerCase().replaceAll("’", "'");
  if (/^(?:why|how (?:do|can|should) i|what (?:is|are)|explain|should i)\b/.test(t)) return "default";
  if (/\b(?:do not|don't|never) (?:rewrite|refine|save|export)\b/.test(t)) return /\breview\b/.test(t) ? "review" : "default";
  if (quotedReplacement(text) || /\b(?:summary|headline|experience|bullet(?:in)?s?|achievements?|skills?|projects?)\b[\s\S]*\b(?:should|needs? to|must|has to) be (?:edited|changed|updated|rewritten|improved|revised)\b/.test(t)) return "refine";
  if (isEvidenceDraftCommand(text) || /^(?:edit list|(?:please\s+)?(?:make|apply|do)\s+(?:these\s+)?(?:changes|edits))\s*:/i.test(text.trim()) || /^(?:find|review|check)\s+(?:similar|duplicate|near-duplicate)\s+(?:bullets|skills|achievements)\b/i.test(text.trim())) return "refine";
  if (/\bcover[ -]letter\b/.test(t)) return "cover";
  if (/\b(?:mock interview|interview (?:me|practice|coach)|practi[cs]e .*interview|conduct .*interview|start .*interview)\b/.test(t) || t === "interview") return "interview";
  if (/\b(simulate|simulation|gap analysis|how do i stack up)\b/.test(t)) return "simulate";
  if (/\b(keyword coverage|check keywords|match my cv|compare my cv)\b/.test(t)) return "match";
  if (/\b(review|critique|assess)\b/.test(t) && !/\b(rewrite|refine)\b/.test(t)) return "review";
  if (/\b(refine|rewrite|tailor|rephrase|revise)\b/.test(t) || /\b(improve|edit|update|set|change|replace|add|append|insert|remove|delete|move|merge|create|deduplicate|shorten|draft|generate|suggest|write|format|polish)\b.*\b(summary|headline|experience|bullet(?:in)?s?|achievements?|skills?|projects?|education|certifications?|contact link)\b/.test(t)) return "refine";
  if (/\b(templates?|change layout)\b/.test(t)) return "template";
  if (/\b(track applications|my applications|application tracker|kanban)\b/.test(t)) return "applications";
  if (/\b(export|download|copy as text)\b/.test(t)) return "export";
  if (/\b(my library|saved cv|open a cv|load a cv|my cvs|my versions)\b/.test(t)) return "library";
  if (/^(?:please )?save\b/.test(t)) return "save";
  if (previous && /^(?:please )?(make (it|that|this)|try again|now focus|focus on|shorten|expand|use a|keep it|more|less)\b/.test(t)) return previous;
  return "default";
}

/** The CV parts a lowercase clause names: summary, title, skills, exp:n, prj:n. */
export function cvTargets(cv: CVData, clause: string) {
  const ids = new Set<string>();
  if (/\b(summary|profile|professional statement)\b/.test(clause)) ids.add("summary");
  if (/\b(headline|title)\b/.test(clause)) ids.add("title");
  if (/\bskills?\b/.test(clause)) ids.add("skills");
  const normalize = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const words = " " + normalize(clause) + " ";
  const named = (value: string) => {
    const name = normalize(value).replace(/\s+(inc|ltd|llc|limited|plc|gmbh)$/, "");
    return name.length >= 2 && words.includes(" " + name + " ");
  };
  const jobs = cv.experience.map(e => named(e.company));
  const projects = cv.projects.map(p => named(p.name));
  const specificJob = /\bexperience (?:at|with|for) |\b(?:my|the|only|just) (?!my |the |work |professional |employment |job |relevant |career )\S+ experience\b/.test(clause);
  jobs.forEach((match, i) => {
    if (match || (!specificJob && !jobs.includes(true) && /\b(experience|employment|work history)\b/.test(clause))) ids.add("exp:" + i);
  });
  projects.forEach((match, i) => {
    if (match || (!projects.includes(true) && /\bprojects?\b/.test(clause))) ids.add("prj:" + i);
  });
  return ids;
}

/** Resolve supported section and employer restrictions before spending a run. */
export function refineScope(cv: CVData, guidance?: TaskGuidance): Set<string> | undefined {
  if (!guidance) return undefined;
  const text = guidance.instruction.toLowerCase().replaceAll("’", "'");
  const clauses = text.split(/[.;\n]|,?\s+(?=(?:but |and )?(?:do not|don't|without|except|leave |keep |avoid ))/);
  const allow = new Set<string>(), deny = new Set<string>();
  const exclusive = /\b(only|just|solely|exclusively)\b/.test(text);
  for (const clause of clauses) {
    const excluded = /\b(do not|don't|without|except|avoid|exclude|unchanged|untouched|as is|leave alone)\b/.test(clause);
    // A named employer or skill in a focus phrase is context, not another edit target.
    const [scope] = clause.split(/\s+(?:focusing on|emphasizing|highlighting|to highlight|to emphasize|to include|with a focus on)\b/);
    const ids = cvTargets(cv, scope);
    if (/\b(education|certifications?|references|contact details|contact link)\b/.test(scope) && !excluded) return new Set();
    for (const id of ids) (excluded ? deny : allow).add(id);
  }
  if (!allow.size && !deny.size && guidance.previousInstruction && /\b(it|that|again|shorter|longer|more concise)\b/.test(text)) {
    return refineScope(cv, { instruction: guidance.previousInstruction });
  }
  if (!allow.size && exclusive) return allow;
  if (!allow.size && !deny.size) return undefined;
  if (!allow.size && deny.size) {
    for (const id of ["summary", "title", "skills", ...cv.experience.map((_, i) => "exp:" + i), ...cv.projects.map((_, i) => "prj:" + i)]) allow.add(id);
  }
  for (const id of deny) allow.delete(id);
  return allow;
}


// A Studio handoff must not treat a matching name, summary and job count as
// equality. Conservative structural comparison also protects skills, dates,
// bullets and every other field the user could have edited.
export function sameWorkingCv(a: CVData, b: CVData): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
