import { looksLikeCV, looksLikeJobDescription } from "@/lib/occ/document-validation";
import { isEvidenceDraftCommand, quotedReplacement, requestWithBullets, type AttachmentKind } from "./copilotTask";

/** Beyond this, text that looks like a document is offered as an attachment before it is sent. */
export const LONG_PASTE = 1000;

export type PasteCandidate = { kind: AttachmentKind; text: string; instruction: string };

// Only propose an interpretation. A document never enters history or triggers a run
// until the user has seen the split and explicitly chosen how to use it.
const request = /^(?:(?:i(?:['’]d| would)?\s+(?:like|want|need)\s+(?:you\s+)?to|please|now|can you|could you|would you)\s+)*(?:review|critique|assess|tailor|refine|rewrite|compare|simulate|evaluate|write|draft|create|generate|prepare|help me|interview me|how (?:do|can|would)|what (?:should|would|are))\b/i;
const heading = /^(?:here(?:'s| is) (?:my |the )?)?(?:cv|résumé|resume|jd|job description)\s*:?\s*$/i;
const advert = /\b(?:we(?:'re| are) (?:hiring|looking for|seeking)|you will|ideal candidate|job vacancy|apply now|job description)\b|(?:^|\n)\s*(?:responsibilities|requirements|qualifications|duties)\s*[:\n]/i;
const section = /(?:^|\n)\s*(?:professional summary|work experience|employment history|education|skills|projects|certifications)\s*[:\n]/i;
// "I want to change the bullet at X to include ..." followed by the bullet is a CV
// edit request with its target, not a pasted CV.
const edit = /^(?:(?:i(?:'d| would)?\s+(?:like|want|need)\s+(?:you\s+)?to|please|can you|could you|would you|help me)\s+)*(?:change|update|edit|improve|rewrite|revise|modify|amend|tweak|enhance|strengthen|refine|rephrase|replace|add|include)\b.*\b(?:bullet(?:\s+point)?s?|bulletins?|achievements?|summary|headline|experience|skills?|projects?)\b/i;

export function detectPaste(raw: string): PasteCandidate | null {
  const value = raw.trim();
  if (value.length < 30 || isEvidenceDraftCommand(value) || /^edit list\s*:/i.test(value)) return null;
  if ((quotedReplacement(value) || edit.test(value.split(/\r?\n/, 1)[0])) && value.length <= LONG_PASTE && !section.test(value)) return null;
  // At any length: the text under the request is the new wording, not a CV or a job.
  if (requestWithBullets(value) && !section.test(value) && !advert.test(value)) return null;
  let text = value;
  let instruction = "";
  // Split only at a visible boundary. Leave the entire candidate editable.
  const lines = value.split(/\r?\n/);
  const inline = /^([^\n:]{3,500}):\s+((?:we are |we're |job description\b|jd:|cv:)[\s\S]+)/i.exec(value);
  if (inline && request.test(inline[1])) {
    instruction = inline[1].trim();
    text = inline[2].trim();
  } else if (lines.length > 1) {
    if (request.test(lines[0])) instruction = lines.shift()!.trim();
    else if (request.test(lines[lines.length - 1]) && !/^(?:write|create|prepare|review) (?!my |a cover|the cv|this )/i.test(lines[lines.length - 1])) {
      instruction = lines.pop()!.trim();
    }
    text = lines.join("\n").trim();
  }
  const label = text.split("\n", 1)[0].trim();
  const labelled = heading.test(label) && text.includes("\n");
  if (labelled) text = text.slice(text.indexOf("\n") + 1).trim();
  if (text.length < 30) return null;
  const multiline = text.includes("\n");
  if (!multiline && !labelled && /^(?:what|how|why|can|could|should|do|is|which|please|review|refine|rewrite|tailor)\b/i.test(text)) return null;
  const cv = looksLikeCV(text);
  const job = looksLikeJobDescription(text);
  if (labelled) return { kind: /\b(?:jd|job description)\b/i.test(label) ? "job" : "cv", text, instruction };
  if (cv && (section.test(text) || multiline || text.length >= 180)) return { kind: "cv", text, instruction };
  if (advert.test(text) || (job && (multiline || text.length > 250))) return { kind: "job", text, instruction };
  if (section.test(text) || (multiline && text.length > 1000)) return { kind: "cv", text, instruction };
  return null;
}
