import { CANCELLED, INTENT_ACTIONS, INTENT_TRANSITIONS, userSupplied, type ChatTurn } from "../contracts";
import { hasPending, isQuestion, validOffer } from "../contracts/intent";

/**
 * Models often get the meaning right and one detail of the shape wrong. This settles only slips with a single
 * safe reading, before the strict check. It never adds wording: every value must still be the user's own.
 */
type Data = Record<string, unknown>;
type Context = { message: string; earlier: readonly string[]; proposed: readonly string[]; question?: string; requested?: unknown; interview: boolean; state?: string; cv: string; history: readonly ChatTurn[]; attempt: 1 | 2 };

const isObject = (v: unknown): v is Data => !!v && typeof v === "object" && !Array.isArray(v);
const filled = (v: unknown): v is string => typeof v === "string" && !!v.trim();
const words = (s: string) => s.trim().split(/\s+/);
const plain = (s: string) => s.trim().replace(/\s+/g, " ").replace(/[.;,]+$/, "").toLowerCase();

/** The bullet an operation points at, read from the CV index. Undefined unless exactly one entry has that name. */
export function indexedItem(cv: string, op: Data): string | undefined {
  if (!filled(op.name) || typeof op.position !== "number") return undefined;
  const lines = cv.split("\n");
  const heads = lines.flatMap((line, i) => plain(line).startsWith(plain(`${op.section}: ${op.name} (`)) ? [i] : []);
  if (heads.length !== 1) return undefined;
  for (const line of lines.slice(heads[0] + 1)) {
    const item = /^(\d+): (.+)$/.exec(line);
    if (!item) return undefined;
    if (Number(item[1]) === op.position) return item[2];
  }
  return undefined;
}

/** The same change with the words that stay the same left out: "latency by 27%" to "latency by 31%" is "27%" to "31%". */
export function smallestSwap(from: string, value: string): { from: string; value: string } | null {
  const a = words(from), b = words(value);
  let start = 0;
  while (start < a.length && start < b.length && plain(a[start]) === plain(b[start])) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && plain(a[a.length - 1 - end]) === plain(b[b.length - 1 - end])) end++;
  let [x, y] = [a.slice(start, a.length - end).join(" "), b.slice(start, b.length - end).join(" ")];
  const mark = /[.,;:!?]$/.exec(x)?.[0];
  if (mark && y.endsWith(mark)) { x = x.slice(0, -1); y = y.slice(0, -1); }
  return x && y ? { from: x, value: y } : null;
}

/** The start or end of `from` that the user actually quoted, so words they didn't mention stay in place. */
function quotedPart(from: string, message: string): string | null {
  const list = words(from);
  for (let size = list.length - 1; size >= 4; size--) {
    for (const part of [list.slice(-size), list.slice(0, size)]) if (message.includes(part.join(" "))) return part.join(" ");
  }
  return null;
}

const FIGURE = String.raw`([€$£]?)\d+(?:[.,]\d+)*\s?(%|\p{L}{1,3}(?!\p{L}))?`;
const unitOf = (m: RegExpMatchArray) => `${m[1]}${(m[2] ?? "").toLowerCase()}`;
/** "That should be 31%" corrects the one percentage in the proposal, even when the model pointed at another figure. */
function correctedFigure(value: string, proposed: readonly string[]): string | null {
  const wanted = new RegExp(`^${FIGURE}$`, "u").exec(value.trim());
  if (!wanted || !unitOf(wanted) || proposed.length !== 1) return null;
  const same = [...proposed[0].matchAll(new RegExp(FIGURE, "gu"))].filter(m => unitOf(m) === unitOf(wanted));
  return same.length === 1 ? same[0][0] : null;
}

const PARTS = [["summary", /\b(?:summary|profile)\b/i], ["headline", /\b(?:headline|title)\b/i], ["skills", /\bskills?\b/i]] as const;
const partsIn = (s: string) => PARTS.flatMap(([part, pattern]) => pattern.test(s) ? [part] : []);

/** Repairs the wrapper around an edit whose operations are clear. The strict check still judges every operation. */
function wrapped(data: Data, { question, proposed }: Context): Data {
  const moves: readonly unknown[] = INTENT_TRANSITIONS, actions: readonly unknown[] = INTENT_ACTIONS;
  if (Array.isArray(data.operations) && (data.kind === undefined || ["start", "continue", "correct", "resume"].includes(String(data.kind)))) {
    data = { ...data, kind: "edit", transition: data.transition ?? data.kind };
  } else if (data.kind === undefined && data.operations === undefined && actions.includes(data.action) && (data.transition !== undefined || !proposed.length)) {
    const { transition, then, ...op } = data;
    data = { kind: "edit", transition: transition ?? (question ? "continue" : "start"), operations: [op], ...(then === undefined ? {} : { then }) };
  }
  // "then" names a next step. A transition there isn't one, so nothing the user asked for is lost.
  if (data.kind === "edit" && moves.includes(data.then)) {
    return Object.fromEntries(Object.entries(data).filter(([key]) => key !== "then"));
  }
  return data;
}

function settleOperation(op: Data, { message, earlier, proposed, cv }: Context): Data {
  const sources = [message, ...earlier];
  const { action, value, ...rest } = op;
  if (!filled(value)) return op;
  const own = userSupplied(value, sources);
  // These take no value. Wording the model wrote for them is dropped, never used.
  if ((action === "rewrite" || action === "remove" || action === "move") && !own) return { action, ...rest };
  if (action !== "replace") return op;
  if (!own) {
    const base = filled(op.from) ? proposed.map(p => p.slice(p.toLowerCase().indexOf(String(op.from).toLowerCase())).slice(0, String(op.from).length))
      .find(p => p.toLowerCase() === String(op.from).toLowerCase()) ?? op.from
      : proposed.length === 1 ? proposed[0] : proposed.length ? undefined : indexedItem(cv, op);
    const swap = base ? smallestSwap(base, value) : null;
    return swap && userSupplied(swap.value, sources) ? { ...op, ...swap } : op;
  }
  if (filled(op.from) && /\d/.test(op.from) && proposed.length && !message.includes(op.from) && userSupplied(value, [message])) {
    const from = correctedFigure(value, proposed);
    if (from) return { ...op, from };
  }
  if (filled(op.from) && !proposed.length && !message.includes(op.from)) {
    const from = quotedPart(op.from, message);
    if (from) return { ...op, from };
  }
  return op;
}

/** Targets as the prompt names them. The screen says "your summary", so a model may too. */
const named = (list: unknown) => Array.isArray(list) ? list.map(t => typeof t === "string" ? t.replace(/^your\s+/i, "") : t) : list;

/** The question the user has just answered, asked again: the same text, or only choices it already gave. */
function asksAgain(data: Data, question: string): boolean {
  const known = new Set(plain(question).split(/[^\p{L}\p{N}]+/u));
  const covered = (s: unknown) => filled(s) && plain(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean).every(word => known.has(word));
  return covered(data.text) || Array.isArray(data.options) && data.options.length > 0 && data.options.every(covered);
}

/** The edits already waiting for approval, sent again. */
function sameEdits(operations: unknown[], requested: unknown): boolean {
  const shape = (op: unknown) => isObject(op) ? JSON.stringify(Object.entries(op).sort(([a], [b]) => a < b ? -1 : 1)) : "";
  return Array.isArray(requested) && requested.length === operations.length && operations.every((op, i) => !!shape(op) && shape(op) === shape(requested[i]));
}

/** The sections to refine, when the edits are only rewrites and at least one names a whole section instead of an item. */
function wholeSections(operations: unknown[], message: string): string[] | null {
  const parts = operations.map(op => {
    if (!isObject(op) || op.action !== "rewrite" || op.value !== undefined || op.position !== undefined || op.from !== undefined) return null;
    if (op.section === "basics") return op.field === "title" ? "headline" : op.field === "summary" ? "summary" : null;
    // One group of skills is narrower than the section, so it isn't widened.
    if (op.section === "skills") return filled(op.name) && op.name.toLowerCase() !== "skills" && message.toLowerCase().includes(op.name.toLowerCase()) ? null : "skills";
    return op.section === "experience" || op.section === "projects" ? filled(op.name) ? op.name : op.section : null;
  });
  const clear = parts.every((p): p is string => !!p);
  return clear && operations.some(op => isObject(op) && op.section !== "basics") ? [...new Set(parts)] : null;
}

const REWRITE = /^(?:please\s+|can you\s+|could you\s+)?(?:make|rewrite|rephrase|reword|refine|improve|tighten|shorten|polish|revise|strengthen|sharpen)\b/i;

/** The offer already on screen, made again. A new offer that adds a part is not the same one. */
function repeats(offer: Data, state?: string): boolean {
  const open = state ? JSON.parse(state)?.offer : null;
  if (!open || offer.do !== "refine" || !Array.isArray(offer.targets) || !offer.targets.length) return false;
  const shown = `${open.action ?? ""} ${Array.isArray(open.parts) ? open.parts.join(" ") : ""}`.toLowerCase();
  return offer.targets.every(t => filled(t) && shown.includes(t.toLowerCase()));
}

/**
 * Every answer states its next step: an offer, or "none". Leaving it out is a slip the model can correct, whatever the
 * language, so it is asked once more. Returns null for that, and otherwise the answer without the "none".
 */
function statedNextStep(data: Data, attempt: 1 | 2): Data | null {
  if (data.kind !== "answer" || ["cancel", "pause", "resume"].includes(String(data.transition))) return data;
  if (data.offer !== "none") return validOffer(data.offer) || attempt === 2 ? data : null;
  return Object.fromEntries(Object.entries(data).filter(([key]) => key !== "offer"));
}

export function settleIntent(raw: unknown, context: Context): unknown {
  if (!isObject(raw)) return raw;
  const data = statedNextStep(wrapped(raw, context), context.attempt);
  if (!data) return null;
  if (data.kind === "accept" && data.targets !== undefined) data.targets = named(data.targets);
  if (data.kind === "answer" && isObject(data.offer) && data.offer.targets !== undefined) data.offer = { ...data.offer, targets: named(data.offer.targets) };
  const { message, earlier, proposed, question, state } = context;
  const pending = hasPending(state);
  // The decision is the whole answer, so a cancel with no words is complete.
  if (data.kind === "answer" && data.transition === "cancel" && !filled(data.text) && (data.text === undefined || typeof data.text === "string")) return { ...data, text: CANCELLED };
  // One more try to act on the answer. If the model still can't tell, asking again is better than guessing.
  if (data.kind === "clarify" && question && context.attempt === 1 && !isQuestion(message) && asksAgain(data, question)) return null;
  if (data.kind === "answer" && !isQuestion(message)) {
    // Repeating the open offer usually means a yes was missed. Accepting spends an allowance, so the model decides again; code never assumes it.
    if (isObject(data.offer) && repeats(data.offer, state)) return context.attempt === 1 ? null : data;
    // "Make it more senior" is about the part just discussed, so the offer stays on it.
    if (/\b(?:it|that|this)\b/i.test(message) && !partsIn(message).length) {
      const about = partsIn(context.history.findLast(turn => turn.role === "you")?.text ?? "");
      if (about.length === 1 && isObject(data.offer) && Array.isArray(data.offer.targets) && data.offer.targets.includes(about[0])) {
        return { ...data, offer: { ...data.offer, targets: about } };
      }
      // They asked for the rewrite, so advice alone is a dead end. The offer is a button: nothing runs until they take it.
      if (about.length === 1 && data.offer === undefined && data.transition !== "cancel" && REWRITE.test(message.trim())) return { ...data, offer: { do: "refine", targets: about } };
    }
    // Only a question back to the user: that is a clarification.
    if (data.offer === undefined && filled(data.text) && /^[^.!?]+\?$/.test(data.text.trim())) return { ...data, kind: "clarify" };
  }
  // "Yes" to edits awaiting approval shows them. It never approves them.
  if (data.kind === "accept" && !pending.offer && (pending.approval || proposed.length)) {
    return { kind: "tool", transition: "continue", tool: "show-proposal" };
  }
  // "Stop practice and do that" names the next task. Anywhere else, cancel plus a tool may mean "stop that tool",
  // so it is refused rather than started.
  if (data.kind === "tool" && data.transition === "cancel" && context.interview &&
    !["interview", "interview-answer", "show-proposal"].includes(String(data.tool))) return { ...data, transition: "start" };
  if (data.kind !== "edit" || !Array.isArray(data.operations)) return data;
  // Sending the waiting edits again changes nothing, so show them. This never approves them.
  if (proposed.length && data.transition !== "cancel" && data.then === undefined && sameEdits(data.operations, context.requested)) {
    return { kind: "tool", transition: "continue", tool: "show-proposal" };
  }
  const operations = data.operations.map(op => isObject(op) ? settleOperation(op, context) : op);
  // A rewrite of whole sections is a refine, not an edit of one item. Offer exactly those, so the user sees the cost first.
  const whole = wholeSections(operations, message);
  if (whole && data.then === undefined && data.transition !== "cancel" && data.transition !== "correct") {
    return { kind: "answer", transition: data.transition, text: "That covers a whole section, so I’d do it as one rewrite.", offer: { do: "refine", targets: whole } };
  }
  // Putting the current bullet back would lose what the user asked for. Refuse it, so the repair can read it again.
  if (operations.some(op => isObject(op) && op.action === "replace" && filled(op.value) &&
    [op.from, indexedItem(context.cv, op)].some(now => filled(now) && plain(now) === plain(String(op.value))))) return null;
  // The answer to Copilot's own question belongs to that task, even when it is labelled as a new one.
  const values = operations.flatMap(op => isObject(op) && filled(op.value) ? [op.value] : []);
  const answers = data.transition === "start" && !!question && values.some(v => !userSupplied(v, [message])) && values.every(v => userSupplied(v, [message, ...earlier]));
  return { ...data, ...(answers ? { transition: "continue" } : {}), operations };
}

/** What a refused reply looked like, for the log. Field names and fixed labels only, never wording. */
export function replyShape(content: string): string {
  let data: unknown;
  try { data = JSON.parse(content); } catch { return "not-json"; }
  if (!isObject(data)) return "not-an-object";
  const label = (v: unknown) => typeof v === "string" && /^[a-z-]{1,20}$/.test(v) ? v : typeof v;
  const keys = (o: Data) => Object.keys(o).slice(0, 10).map(k => /^[a-z]{1,16}$/i.test(k) ? k : "?").join(",");
  const operations = Array.isArray(data.operations) ? data.operations.slice(0, 5).map(op => isObject(op) ? `${label(op.action)}:${label(op.section)}(${keys(op)})` : typeof op) : [];
  return [label(data.kind), label(data.transition), data.tool === undefined ? "" : label(data.tool), keys(data), ...operations].filter(Boolean).join(" ");
}
