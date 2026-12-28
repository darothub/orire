import { chatUserPrompt, parseChatReply, CHAT_SYSTEM, type ChatInput, type ChatReply, type IntentResult } from "../contracts";
import { hasPending, openSuggestions, parseIntentResult } from "../contracts/intent";
import { intentContext, INTENT_REPAIR, INTENT_SYSTEM } from "./intent";

export interface ChatProvider {
  generate(system: string, user: string, input: ChatInput): Promise<string | null>;
}
export type ChatOutcome = { ok: true; reply: ChatReply | IntentResult } | { ok: false; reason: "unavailable" | "invalid-reply" };
/** Pure orchestration; host owns authorization, metering and refunds. */
export async function executeChat(input: ChatInput, provider: ChatProvider): Promise<ChatOutcome> {
  const context = input.interpreter ? intentContext(input) : null;
  if (!context) {
    const content = await provider.generate(CHAT_SYSTEM, chatUserPrompt(input), input);
    if (content === null) return { ok: false, reason: "unavailable" };
    const reply = parseChatReply(content);
    return reply ? { ok: true, reply } : { ok: false, reason: "invalid-reply" };
  }
  const known = [input.cv, input.task, input.state, ...input.history.filter(t => t.role === "you").map(t => t.text)].join("\n");
  const open = openSuggestions(input.state);
  const pending = hasPending(input.state);
  const read = (content: string) => parseIntentResult(content, input.message, context.priorUserTurns, context.proposed, known, open, pending);
  const first = await provider.generate(INTENT_SYSTEM, context.user, input);
  if (first === null) return { ok: false, reason: "unavailable" };
  // One repair attempt for output that breaks the contract. The user pays for one reply either way.
  const reply = read(first) ??
    (first.trim() ? read(await provider.generate(INTENT_SYSTEM + INTENT_REPAIR, context.user, input) ?? "") : null);
  return reply ? { ok: true, reply } : { ok: false, reason: "invalid-reply" };
}
