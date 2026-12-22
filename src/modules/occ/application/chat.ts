import { chatUserPrompt, parseChatReply, CHAT_SYSTEM, type ChatInput, type ChatReply, type IntentResult } from "../contracts";
import { parseIntentResult } from "../contracts/intent";
import { intentContext, INTENT_SYSTEM } from "./intent";

export interface ChatProvider {
  generate(system: string, user: string, input: ChatInput): Promise<string | null>;
}
export type ChatOutcome = { ok: true; reply: ChatReply | IntentResult } | { ok: false; reason: "unavailable" | "invalid-reply" };
/** Pure orchestration; host owns authorization, metering and refunds. */
export async function executeChat(input: ChatInput, provider: ChatProvider): Promise<ChatOutcome> {
  const context = input.interpreter ? intentContext(input) : null;
  const content = await provider.generate(context ? INTENT_SYSTEM : CHAT_SYSTEM, context?.user ?? chatUserPrompt(input), input);
  if (content === null) return { ok: false, reason: "unavailable" };
  const reply = context ? parseIntentResult(content, input.message, context.priorUserTurns, context.proposed) : parseChatReply(content);
  return reply ? { ok: true, reply } : { ok: false, reason: "invalid-reply" };
}
