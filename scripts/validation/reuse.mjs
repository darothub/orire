import { readFileSync, readdirSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { evidenceErrors, browserTiers, requiredStages, readBrowserReport } from "./evidence.mjs";

/** Developer convenience only. Local files are not remote attestations. */
export function verifyLocalEvidence(file, identity) {
  try {
    const report = JSON.parse(readFileSync(file, "utf8"));
    const errors = evidenceErrors(report, identity.commit, identity.base, identity.tree);
    if (report.source !== "local-untrusted" || report.lockfileDigest !== identity.lockfileDigest) errors.push("Wrong evidence source or lockfile");
    if (!Number.isFinite(Date.parse(report.finishedAt))) errors.push("Missing completion time");
    const root = dirname(file);
    for (const stage of requiredStages) {
      const stored = JSON.parse(readFileSync(join(root, stage + ".json"), "utf8"));
      const entry = report.stages?.find(s => s.stage === stage);
      if (!entry || JSON.stringify(stored) !== JSON.stringify(entry) || stored.passed !== true ||
          !Array.isArray(stored.commands) || stored.commands.length === 0 ||
          stored.commands.some(command => command.exitCode !== 0 || command.signal !== null)) errors.push("Invalid stage evidence: " + stage);
    }
    for (const tier of browserTiers) {
      const stored = readBrowserReport(root, tier);
      if (JSON.stringify(stored) !== JSON.stringify(report.browsers?.find(b => b.tier === tier))) errors.push("Changed browser evidence: " + tier);
    }
    return errors.length ? { errors } : { errors, report, file };
  } catch {
    return { errors: ["Missing or unreadable local validation artifacts"] };
  }
}
export function findLocalEvidence(root, identity, explicit) {
  const dir = join(root, ".orire-validation", identity.commit);
  if (!existsSync(dir)) return { errors: ["No local evidence for this commit"] };
  // Only use the most recent attempt: a later failure invalidates older success.
  const attempts = readdirSync(dir, { withFileTypes: true }).filter(x => x.isDirectory()).map(x => x.name).sort().reverse();
  if (!attempts.length) return { errors: ["No validation attempts"] };
  const latest = join(dir, attempts[0], "evidence.json");
  if (explicit && resolve(explicit) !== resolve(latest)) return { errors: ["Explicit evidence must reference the latest attempt"] };
  return verifyLocalEvidence(latest, identity);
}
export const digest = bytes => createHash("sha256").update(bytes).digest("hex");
