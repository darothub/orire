import { describe, it, expect } from "vitest";
import { routeFallback, routeTask, MANAGED_MODEL, type AiTaskType } from "@/lib/ai/server/providerRouter";

import { PROVIDERS } from "@/lib/ai/types";
import { modelAllowedOnPlan } from "@/lib/plan/plan";

describe("providerRouter", () => {
  it("routes refine to Claude Haiku 4.5", () => {
    const route = routeTask("refine");
    expect(route).toEqual({ provider: "anthropic", model: "claude-haiku-4-5" });
  });

  it("routes cover-letter to GPT-5.4 Mini", () => {
    const route = routeTask("cover-letter");
    expect(route).toEqual({ provider: "openai", model: "gpt-5.4-mini" });
  });

  it("routes simulate to GPT-5.4 Mini", () => {
    const route = routeTask("simulate");
    expect(route).toEqual({ provider: "openai", model: "gpt-5.4-mini" });
  });

  it("routes judge (pick the best) to GPT-5.4 Mini on ChatGPT", () => {
    const route = routeTask("judge");
    expect(route).toEqual({ provider: "openai", model: "gpt-5.4-mini" });
  });

  it("routes retone to GPT-5.4 Mini", () => {
    const route = routeTask("retone");
    expect(route).toEqual({ provider: "openai", model: "gpt-5.4-mini" });
  });

  it("uses the working managed model for Copilot and all OpenAI-routed tasks", () => {
    const tasks: AiTaskType[] = ["cover-letter", "simulate", "judge", "retone", "evidence", "bullet-review", "agent-analyze", "chat"];
    for (const task of tasks) {
      expect(routeTask(task)).toEqual({ provider: "openai", model: "gpt-5.4-mini" });
    }
    expect(routeFallback("refine")).toEqual({ provider: "openai", model: "gpt-5.4-mini" });
    expect(MANAGED_MODEL.openai).toBe(PROVIDERS.openai.defaultModel);
    expect(PROVIDERS.openai.models).toContain(MANAGED_MODEL.openai);
    expect(modelAllowedOnPlan("free", "openai", MANAGED_MODEL.openai).allowed).toBe(true);
    expect(PROVIDERS.openai.models).not.toContain("gpt-5-mini");
  });

  it("handles all task types consistently", () => {
    const taskTypes: AiTaskType[] = ["refine", "cover-letter", "simulate", "judge", "retone"];
    taskTypes.forEach((taskType) => {
      const route = routeTask(taskType);
      expect(route).toHaveProperty("provider");
      expect(route).toHaveProperty("model");
      expect(["openai", "anthropic"]).toContain(route.provider);
      expect(route.model).toBeTruthy();
    });
  });
});
