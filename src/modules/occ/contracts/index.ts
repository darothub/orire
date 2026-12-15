/** Internal transport compatibility; engine release requires independent evaluation. */
export const OCC_ENGINE_MANIFEST = Object.freeze({
  engineVersion: "0.1.0",
  contractMajor: 1,
  chatPromptRevision: "chat-1",
  chatPolicyRevision: "chat-grounding-1",
  evaluationRevision: "baseline-pending",
});
export type { ChatInput, ChatReply } from "@/lib/occ/chat";
