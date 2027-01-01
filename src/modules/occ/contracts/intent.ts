import {
  CHAT_INTENTS, CHAT_REPLY_MAX, INTENT_ACTIONS, INTENT_FIELDS, INTENT_FOLLOW_UPS, INTENT_SECTIONS,
  INTENT_TOOLS, INTENT_TRANSITIONS, userSupplied, type IntentOffer, type IntentOperation, type IntentResult,
} from "./index";

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const only = (obj: Record<string, unknown>, keys: string[]) => Object.keys(obj).every(k => keys.includes(k));
const oneOf = <T extends string>(value: unknown, choices: readonly T[]): value is T =>
  typeof value === "string" && choices.some(choice => choice === value);
const text = (value: unknown): value is string => typeof value === "string" && !!value.trim();
const index = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;

function validOperation(op: unknown, sources: readonly string[]): op is IntentOperation {
  if (!record(op) || !oneOf(op.action, INTENT_ACTIONS) || !oneOf(op.section, INTENT_SECTIONS)) return false;
  const { action, section, value } = op;
  const keys = ["action", "section"];
  if (section === "basics") {
    if (!["set", "rewrite", "replace", "augment"].includes(action) || !oneOf(op.field, INTENT_FIELDS)) return false;
    keys.push("field");
    if (action === "replace") {
      if (!text(op.from)) return false;
      keys.push("from");
    }
  } else {
    if (action === "set" || ("name" in op && !text(op.name)) || (!text(op.name) && !text(op.from))) return false;
    keys.push("name");
    if (section === "experience" || section === "projects") {
      if ("role" in op && !text(op.role)) return false;
      keys.push("role");
    }
    if (action !== "append") {
      if ("from" in op && !text(op.from)) return false;
      if ("position" in op ? !index(op.position) : !text(op.from)) return false;
      keys.push("position", "from");
    }
    if (action === "move") {
      if (!index(op.to) || op.to === op.position) return false;
      keys.push("to");
    }
  }
  if (action === "replace" || action === "append" || action === "augment" || action === "set") {
    if (!text(value) || !userSupplied(value, sources)) return false;
    keys.push("value");
  }
  return only(op, keys);
}

/** Tappable answers. A tap is sent as the user's own words, so a figure nobody supplied must not get in this way. */
function safeOptions(value: unknown, known: string): string[] | undefined {
  if (!Array.isArray(value) || value.length < 2 || value.length > 5) return undefined;
  if (!value.every((o): o is string => text(o) && o.length <= 100)) return undefined;
  const options = value.map(o => o.trim());
  if (new Set(options.map(o => o.toLowerCase())).size !== options.length) return undefined;
  const figures = (s: string): string[] => s.match(/\d+(?:[.,]\d+)*/g) ?? [];
  const seen = new Set(figures(known));
  return options.every(o => figures(o).every(n => seen.has(n))) ? options : undefined;
}

/** A question about a suggestion, or a bare "Refine", is never the user choosing that suggestion. */
export function acceptsSuggestion(message: string): boolean {
  const said = message.trim().toLowerCase().replace(/^(?:please|ok(?:ay)?|and|so|but|hi|hello)[,\s]+/, "");
  if (/^(?:refine|review|simulate|match)(?: (?:my|the|this))?(?: (?:whole|entire))?(?: (?:cv|resume))?(?: again)?[.!?]*$/.test(said)) return false;
  if (/^(?:can|could|would|will) (?:you|we) (?!explain|tell|say)|^(?:can|could|may) i (?:use|have|keep|take)\b/.test(said)) return true;
  return !said.endsWith("?") && !/^(?:what|why|how|who|when|where|which|explain|tell me|do you|did you|does|is|are|was|should)\b/.test(said);
}

/** Asking, rather than telling. "Can you do that?" is a request. */
export const isQuestion = (message: string) => message.trim().endsWith("?") && !/^(?:can|could|would|will) (?:you|we)\b/i.test(message.trim());

const targets = (value: unknown): value is string[] => Array.isArray(value) && value.length > 0 && value.length <= 8 &&
  value.every(t => text(t) && t.length <= 100);

/** Only refine is limited to parts of the CV. */
export function validOffer(value: unknown): value is IntentOffer {
  return record(value) && only(value, ["do", "targets"]) && oneOf(value.do, CHAT_INTENTS) &&
    (value.targets === undefined || value.do === "refine" && targets(value.targets));
}

/** Whether something is waiting that "yes" could refer to. */
export function hasPending(state?: string): { offer: boolean; approval: boolean; any: boolean } {
  const s = state ? JSON.parse(state) : null;
  return { offer: !!s?.offer, approval: !!s?.awaitingApproval, any: !!(s?.offer || s?.awaitingApproval || openSuggestions(state).length) };
}

/** The numbers of the suggestions on screen, from the request's state. */
export function openSuggestions(state?: string): number[] {
  const items = state ? JSON.parse(state)?.suggestions?.items : null;
  return Array.isArray(items) ? items.map(item => item?.n).filter(index) : [];
}

/** Fail closed: no prose fallback, stripping unknown fields, or partial batches. */
export function parseIntentResult(
  content: string, message: string, priorUserTurns: readonly string[] = [], proposed: readonly string[] = [], known = "", open?: readonly number[],
  pending?: { offer: boolean; any: boolean }, settle?: (data: unknown) => unknown,
): IntentResult | null {
  let data: unknown;
  try { data = JSON.parse(content); } catch { return null; }
  if (settle) data = settle(data);
  if (!record(data) || !oneOf(data.transition, INTENT_TRANSITIONS)) return null;
  const { transition, kind } = data;
  if (transition === "cancel" && kind !== "answer") return null;
  const keys = ["kind", "transition"];
  if (kind === "clarify" && data.options !== undefined) {
    if (!only(data, [...keys, "text", "options"]) || !text(data.text) || data.text.length > CHAT_REPLY_MAX) return null;
    // The question still stands without its choices, so unusable choices are dropped.
    const options = safeOptions(data.options, [message, ...priorUserTurns, known].join("\n"));
    return { kind, transition, text: data.text, ...(options ? { options } : {}) };
  }
  if (kind === "accept") {
    // Accepting spends an allowance, so asking about an offer is never taking it.
    return only(data, [...keys, "targets"]) && !!pending?.offer &&
      !isQuestion(message) &&
      (data.targets === undefined || targets(data.targets)) ? { kind, transition, ...(data.targets ? { targets: data.targets } : {}) } : null;
  }
  if (kind === "answer" && data.offer !== undefined) {
    if (!only(data, [...keys, "text", "offer"]) || !text(data.text) || data.text.length > CHAT_REPLY_MAX) return null;
    // The advice still stands without its button, so an unusable offer is dropped.
    return { kind, transition, text: data.text, ...(validOffer(data.offer) ? { offer: data.offer } : {}) };
  }
  if (kind === "select") {
    const { picks } = data;
    return only(data, [...keys, "picks"]) && Array.isArray(picks) && picks.length > 0 && picks.length <= 20 &&
      acceptsSuggestion(message) && picks.every((n): n is number => index(n) && (!open || open.includes(n))) && new Set(picks).size === picks.length ? { kind, transition, picks } : null;
  }
  if (kind === "answer" || kind === "clarify") {
    return only(data, [...keys, "text"]) && text(data.text) && data.text.length <= CHAT_REPLY_MAX
      ? { kind, transition, text: data.text } : null;
  }
  if (kind === "tool") {
    // Showing a proposal that doesn't exist is a dead end for the user.
    if (data.tool === "show-proposal" && pending && !pending.any && !proposed.length) return null;
    return only(data, [...keys, "tool"]) && oneOf(data.tool, INTENT_TOOLS)
      ? { kind, transition, tool: data.tool } : null;
  }
  if (kind !== "edit" || !only(data, [...keys, "operations", "then"])) return null;
  const { operations, then } = data;
  const sources = transition === "start" ? [message] : [message, ...priorUserTurns];
  if (!Array.isArray(operations) || operations.length < 1 || operations.length > 5 ||
      !operations.every((op): op is IntentOperation => validOperation(op, sources))) return null;
  if (transition === "correct" && proposed.length &&
      operations.some(({ from }) => from && !proposed.some(item => item.includes(from)))) return null;
  if (then !== undefined && !oneOf(then, INTENT_FOLLOW_UPS)) return null;
  return { kind, transition, operations, ...(then === undefined ? {} : { then }) };
}
