import { userSupplied } from "../contracts";
import { hasPending } from "../contracts/intent";

/**
 * Models often get the meaning right and one detail of the shape wrong. This settles only slips with a single
 * safe reading, before the strict check. It never adds wording: every value must still be the user's own.
 */
type Data = Record<string, unknown>;
type Context = { message: string; earlier: readonly string[]; proposed: readonly string[]; question: boolean; interview: boolean; state?: string; cv: string };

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
  if (filled(op.from) && !proposed.length && !message.includes(op.from)) {
    const from = quotedPart(op.from, message);
    if (from) return { ...op, from };
  }
  return op;
}

export function settleIntent(data: unknown, context: Context): unknown {
  if (!isObject(data)) return data;
  const { message, earlier, proposed, question, state } = context;
  const pending = hasPending(state);
  // "Yes" to edits awaiting approval shows them. It never approves them.
  if (data.kind === "accept" && !pending.offer && (pending.approval || proposed.length)) {
    return { kind: "tool", transition: "continue", tool: "show-proposal" };
  }
  // "Stop practice and do that" names the next task. Anywhere else, cancel plus a tool may mean "stop that tool",
  // so it is refused rather than started.
  if (data.kind === "tool" && data.transition === "cancel" && context.interview &&
    !["interview", "interview-answer", "show-proposal"].includes(String(data.tool))) return { ...data, transition: "start" };
  if (data.kind !== "edit" || !Array.isArray(data.operations)) return data;
  const operations = data.operations.map(op => isObject(op) ? settleOperation(op, context) : op);
  // Putting the current bullet back would lose what the user asked for. Refuse it, so the repair can read it again.
  if (operations.some(op => isObject(op) && op.action === "replace" && filled(op.value) &&
    [op.from, indexedItem(context.cv, op)].some(now => filled(now) && plain(now) === plain(String(op.value))))) return null;
  // The answer to Copilot's own question belongs to that task, even when it is labelled as a new one.
  const values = operations.flatMap(op => isObject(op) && filled(op.value) ? [op.value] : []);
  const answers = data.transition === "start" && question && values.some(v => !userSupplied(v, [message])) && values.every(v => userSupplied(v, [message, ...earlier]));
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
