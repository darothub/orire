import type { PlanId } from "@/lib/plan/plan";
import type { ChatIntent } from "@/lib/occ/chat";

export const COPILOT_AGENTS = [
  { id: "auto", label: "Auto", hint: "Choose the best action for each message" },
  { id: "review", label: "CV Review", hint: "Get general or role-specific CV feedback" },
  { id: "simulate", label: "Simulate", hint: "Compare your CV with the job requirements" },
  { id: "refine", label: "Refine", hint: "Review suggested edits to your CV" },
  { id: "interview", label: "Interview Coach", hint: "Practise questions and get feedback" },
  { id: "cover", label: "Cover Letter", hint: "Draft a letter tailored to the role" },
] as const;

export type CopilotAgent = typeof COPILOT_AGENTS[number]["id"];

export const chatMeta = (saved: boolean) => (saved ? "Saved chat" : "Not saved");

/** What a reply suggests the user can tap, by action. */
export const CHAT_ACTION_LABEL: Record<ChatIntent, string> = {
  review: "Review my CV",
  match: "Check keyword coverage",
  refine: "Refine my CV",
  cover: "Draft a cover letter",
  interview: "Practise an interview",
  simulate: "Simulate fit",
};

/** "Refine", "Review my CV": the whole message is the name of an action, so it needs no interpretation. */
export function namedAction(text: string): ChatIntent | null {
  const said = text.trim().toLowerCase().replace(/[.!]+$/, "").replace(/^please /, "").replace(/ again$/, "");
  const exact = (Object.keys(CHAT_ACTION_LABEL) as ChatIntent[]).find(intent => CHAT_ACTION_LABEL[intent].toLowerCase() === said);
  return exact ?? (/^refine(?:(?: (?:my|the|this|whole|entire|active|current))* (?:cv|resume|résumé))?$/.test(said) ? "refine" : /^(?:cv )?review(?: cv)?$/.test(said) ? "review" : /^simulate$/.test(said) ? "simulate" : null);
}

/** "Tailor the active CV to the job description below": a rewrite for the attached job, not a keyword check. */
export const asksToTailor = (text: string) =>
  /^(?:please |can you |could you )?(?:tailor|adapt|customi[sz]e|align)(?: (?:my|the|this|whole|entire|active|current|studio))* (?:cv|resume|résumé)(?: (?:to|for|with)(?: (?:the|this|that|my|attached))* (?:job|role|position|vacancy|jd)(?: (?:description|advert|ad|posting))?(?: (?:below|above|attached))?)?[.!?]*$/i.test(text.trim());

export type ChatAccess = "ok" | "no-replies";

/**
 * Whether the Copilot can answer a free-text message. Every plan may chat; each has
 * its own reply allowance. Unknown usage (not loaded yet) is let through: the server
 * decides, this only chooses which card to show.
 */
export function chatAccess(chat?: { cap: number | null; used: number }): ChatAccess {
  return chat && chat.cap !== null && chat.used >= chat.cap ? "no-replies" : "ok";
}

/** The lowest plan an action needs, or null when every plan can use it. */
export type ActionLock = "pro" | "career";

/**
 * Which actions each plan can run in chat. Review and
 * match call the Career Copilot services (Career); interview practice and the cover
 * letter are paid (Pro has an interview allowance, Career is unlimited); Refine is open and metered by the Studio's own
 * limits. Career gets inline keyword gaps. Both surfaces use the same full simulation allowance.
 */
export function actionLock(plan: PlanId | undefined, intent: ChatIntent): ActionLock | null {
  if (plan === undefined || plan === "career") return null;
  if (intent === "review" || intent === "match") return "career";
  if (intent === "interview" && plan === "free") return "pro";
  if (intent === "cover" && plan === "free") return "pro";
  return null;
}
