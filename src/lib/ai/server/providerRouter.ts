/**
 * orire — automatic provider routing based on AI task type.
 *
 * Routes tasks to optimal providers:
 * - CV refinement → Claude Haiku 4.5 (superior instruction-following, strict fact-grounding)
 * - Cover letter → GPT-5.4 Mini (creative writing)
 * - Interview simulate → GPT-5.4 Mini (ideal candidate profile generation)
 * - Judge ("Help me pick the best") → GPT-5.4 Mini (ChatGPT, provider hidden in UI)
 * - Retone/restructure → GPT-5.4 Mini (tone adjustment)
 * - Copilot chat replies → GPT-5.4 Mini (the cheap model; short answers)
 *
 * This dual-provider approach optimizes for both cost and quality:
 * - Haiku: refinement
 * - GPT-5.4 Mini: cover letter + simulate + retone + judge
 */

import { PROVIDERS, type ProviderId } from "@/lib/ai/types";

export type AiTaskType = "refine" | "cover-letter" | "simulate" | "judge" | "retone" | "evidence" | "bullet-review" | "agent-analyze" | "agent-rewrite" | "chat";

export interface RouteDecision {
  provider: ProviderId;
  model: string;
}

/** Orire's managed default model per provider — the model used when a task is
 *  routed (or failed over) to that provider on orire's keys. */
export const MANAGED_MODEL: Record<ProviderId, string> = {
  openai: PROVIDERS.openai.defaultModel,
  anthropic: PROVIDERS.anthropic.defaultModel,
};

/** The other managed provider — the failover target. */
export function otherProvider(p: ProviderId): ProviderId {
  return p === "openai" ? "anthropic" : "openai";
}

/**
 * The failover route for a task: the other provider with its managed default
 * model. Used when the primary provider is unavailable (outage/transient). The
 * provider is an internal, hidden implementation detail for these auto-routed
 * tasks, so failing over does not change anything the user chose.
 */
export function routeFallback(taskType: AiTaskType): RouteDecision {
  const to = otherProvider(routeTask(taskType).provider);
  return { provider: to, model: MANAGED_MODEL[to] };
}

/**
 * Route an AI task to the optimal provider.
 *
 * @param taskType The type of AI task being performed
 * @returns The provider and model to use for this task
 */
export function routeTask(taskType: AiTaskType): RouteDecision {
  switch (taskType) {
    case "refine":
      return { provider: "anthropic", model: MANAGED_MODEL.anthropic };

    case "cover-letter":
      return { provider: "openai", model: MANAGED_MODEL.openai };

    case "simulate":
      return { provider: "openai", model: MANAGED_MODEL.openai };

    case "judge":
      // "Help me pick the best" runs on Orire's managed ChatGPT key by default
      // (deterministic settings applied in the route), with the judge identity
      // hidden from the UI.
      return { provider: "openai", model: MANAGED_MODEL.openai };

    case "agent-rewrite":
      return { provider: "anthropic", model: MANAGED_MODEL.anthropic };

    case "agent-analyze":
    case "chat":
    case "retone":
    case "evidence":
    case "bullet-review":
      return { provider: "openai", model: MANAGED_MODEL.openai };

    default:
      // Fallback (unreachable in practice, but TS needs exhaustive check)
      const _exhaustive: never = taskType;
      return _exhaustive;
  }
}
