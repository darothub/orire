import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomBytes, createHash } from "node:crypto";
import { isAbsolute } from "node:path";
import { requiredStages, browserTiers } from "./evidence.mjs";

const exec = promisify(execFile);
const sha = /^[a-f0-9]{40}$/;
const digest = /^[a-f0-9]{64}$/;

// The installed supervisor is a root-owned, separately audited host service.
// It owns QEMU, the immutable guest image, network ACLs and guest transport.
// Do not install a candidate-controlled supervisor or grant candidate sudo.
export function createVmDriver({ supervisor, imageDigest, invoke = exec, now = Date.now }) {
  if (!isAbsolute(supervisor ?? "") || !digest.test(imageDigest ?? "")) throw new Error("Protected VM supervisor and image digest required");
  const live = new Map();
  async function call(action, id, args = [], timeout = 120000) {
    const result = await invoke(supervisor, [action, id, ...args], {
      env: { PATH: "/usr/bin:/bin", LANG: "C.UTF-8" },
      timeout, maxBuffer: 8 * 1024 * 1024, encoding: "utf8",
    });
    return JSON.parse(result.stdout);
  }
  function budget(id) {
    const deadline = live.get(id);
    if (!deadline || deadline <= now()) throw new Error("VM execution budget exhausted");
    return Math.min(deadline - now(), 7200000);
  }
  async function destroy(id) {
    const result = await call("destroy", id);
    if (result?.id !== id || result.destroyed !== true || result.processAbsent !== true || result.diskAbsent !== true) return false;
    live.delete(id);
    return true;
  }
  return Object.freeze({
    async create(resources) {
      if (resources.cpu !== 4 || resources.memoryMiB !== 8192 || resources.diskMiB !== 40960 || resources.timeoutMs !== 7200000) throw new Error("Unexpected VM resource policy");
      const id = "orire-" + randomBytes(16).toString("hex");
      live.set(id, now() + resources.timeoutMs);
      try {
        const result = await call("create", id, [imageDigest, "4", "8192", "40960", "7200000"]);
        if (result?.id !== id || result.imageDigest !== imageDigest || result.isolated !== true) throw new Error("VM supervisor rejected isolation");
        return id;
      } catch (error) {
        if (!await destroy(id)) throw new Error("VM creation failed and cleanup unconfirmed", { cause: error });
        throw error;
      }
    },
    async prepare(id, identity) {
      if (![identity.commit, identity.base, identity.tree].every(x => sha.test(x ?? "")) ||
          ![identity.lockfileDigest, identity.policyDigest].every(x => digest.test(x ?? ""))) throw new Error("Invalid guest identity");
      return call("prepare", id, [identity.commit, identity.base, identity.tree, identity.lockfileDigest, identity.policyDigest], budget(id));
    },
    async runStage(id, stage) {
      if (!requiredStages.includes(stage)) throw new Error("Unexpected validation stage");
      return call("stage", id, [stage], budget(id));
    },
    async readBrowserSummary(id, tier) {
      if (!browserTiers.includes(tier)) throw new Error("Unexpected browser tier");
      const result = await call("browser-report", id, [tier], budget(id));
      if (typeof result?.json !== "string") throw new Error("Missing browser report");
      const { stats } = JSON.parse(result.json);
      return { tier, passed: stats.expected, failed: stats.unexpected, flaky: stats.flaky, skipped: stats.skipped,
        digest: createHash("sha256").update(result.json, "utf8").digest("hex") };
    },
    destroy,
  });
}
