import { executeChat } from "../application/chat";
import type { ChatInput } from "../contracts";
import { isAvailabilityFailure, runRoutedWithFailover } from "@/lib/ai/server/failover";
import { DETERMINISTIC } from "@/lib/ai/server/providerCall";
import { fakeAiFor, fakeChatReply } from "@/lib/ai/server/fakeProvider";
import { logger } from "@/lib/obs/logger";
import { fakeIntent } from "./fakeIntent";

export function runOccChat(input: ChatInput, observe?: (raw: string) => void) {
  return executeChat(input, {
    refused: (shape, attempt) => logger.warn("occ.intent.refused", { shape, attempt }),
    async generate(system, user, request) {
      const fake = request.interpreter
        ? fakeAiFor("openai") && fakeAiFor("anthropic")
        : fakeAiFor("openai") || fakeAiFor("anthropic");
      if (fake) {
        return request.interpreter ? JSON.stringify(fakeIntent(request)) : fakeChatReply(request.message);
      }
      const maxTokens = request.interpreter ? 4096 : 500;
      const { call, noKey } = await runRoutedWithFailover("chat", { system, user, opts: { ...DETERMINISTIC, maxTokens } });
      if (call.ok) {
        observe?.(call.content);
        return call.content;
      }
      // Only an availability failure after routing may trigger the limited-mode client.
      if (request.interpreter && (noKey || !isAvailabilityFailure(call))) return "";
      return null;
    },
  });
}
