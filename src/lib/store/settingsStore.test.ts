import { beforeEach, expect, it, vi } from "vitest";

const saved = new Map<string, string>();
vi.stubGlobal("window", { localStorage: {
  getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v), removeItem: (k: string) => void saved.delete(k),
} });
beforeEach(() => { saved.clear(); vi.resetModules(); });

async function modelsAfterLoading(openai: string, version: number) {
  saved.set("orire-settings-v1", JSON.stringify({ version, state: { provider: "openai", models: { openai, anthropic: "claude-haiku-4-5" } } }));
  const { useSettingsStore } = await import("./settingsStore");
  return useSettingsStore.getState().models;
}

it("moves a saved copy of the old default to the new one, and leaves Claude alone", async () => {
  expect(await modelsAfterLoading("gpt-5.4-mini", 6)).toEqual({ openai: "gpt-5.4-nano", anthropic: "claude-haiku-4-5" });
});
it("keeps mini when it was saved after the change", async () => {
  expect((await modelsAfterLoading("gpt-5.4-mini", 7)).openai).toBe("gpt-5.4-mini");
});
