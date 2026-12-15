import "server-only";
import { executeChat } from "@/modules/occ/server";
import type { ChatInput } from "@/modules/occ/contracts";
import { runRoutedWithFailover } from "@/lib/ai/server/failover";
import { DETERMINISTIC } from "@/lib/ai/server/providerCall";
import { fakeAiFor, fakeChatReply } from "@/lib/ai/server/fakeProvider";

export function runOccChat(input: ChatInput) {
  return executeChat(input, {
    async generate(system, user, request) {
      if (fakeAiFor("openai") || fakeAiFor("anthropic")) return fakeChatReply(request.message);
      const served = await runRoutedWithFailover("chat", { system, user, opts: { ...DETERMINISTIC, maxTokens: 500 } });
      return served.call.ok ? served.call.content : null;
    },
  });
}
