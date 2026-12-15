import { chatUserPrompt, parseChatReply, CHAT_SYSTEM, type ChatInput, type ChatReply } from "@/lib/occ/chat";

export interface ChatProvider {
  generate(system: string, user: string, input: ChatInput): Promise<string | null>;
}
export type ChatOutcome = { ok: true; reply: ChatReply } | { ok: false; reason: "unavailable" | "invalid-reply" };
/** Pure orchestration; host owns authorization, metering and refunds. */
export async function executeChat(input: ChatInput, provider: ChatProvider): Promise<ChatOutcome> {
  const content = await provider.generate(CHAT_SYSTEM, chatUserPrompt(input), input);
  if (content === null) return { ok: false, reason: "unavailable" };
  const reply = parseChatReply(content);
  return reply ? { ok: true, reply } : { ok: false, reason: "invalid-reply" };
}
