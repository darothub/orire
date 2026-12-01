import { attest, equalAttestation, ATTESTATION_KEY } from "./config-consistency.mjs";

export const MANIFEST_KEY = "ORIRE_CONFIG_MANIFEST";
export const ROLLOUT_KEYS = ["ORIRE_V4_ENABLED", "ORIRE_V4_ROLLOUT_MODE", "ORIRE_V4_BETA_EMAILS", "ORIRE_OCC_ENABLED", "ORIRE_OCC_BETA_EMAILS", "ORIRE_E2E_BYPASS", "ORIRE_DEV_LOGIN"];
const safeName = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function rolloutErrors(env) {
  const errors = [];
  const enabled = env.ORIRE_V4_ENABLED;
  const mode = env.ORIRE_V4_ROLLOUT_MODE;
  if (enabled !== undefined && !["true", "false"].includes(enabled)) errors.push("Invalid V4 master switch");
  if (mode !== undefined && !["off", "beta", "public"].includes(mode)) errors.push("Invalid V4 rollout mode");
  if (enabled === "true" && !mode) errors.push("Enabled V4 requires explicit rollout mode");
  if (enabled === "true" && mode === "beta" && !(env.ORIRE_V4_BETA_EMAILS ?? "").split(",").some(x => x.trim())) errors.push("Beta rollout requires an allowlist");
  if (env.ORIRE_E2E_BYPASS === "1" || env.ORIRE_DEV_LOGIN === "1" || env.ORIRE_DEV_LOGIN === "true") errors.push("Development bypass cannot be enabled in production");
  return errors;
}

export function manifest(values) {
  return JSON.stringify([...values.keys()].filter(k => k !== MANIFEST_KEY && k !== ATTESTATION_KEY).sort());
}

export function snapshotErrors(env) {
  const errors = rolloutErrors(env);
  let keys;
  try { keys = JSON.parse(env[MANIFEST_KEY] ?? ""); } catch { keys = null; }
  if (!Array.isArray(keys) || keys.some(k => typeof k !== "string" || !safeName.test(k) || k === MANIFEST_KEY || k === ATTESTATION_KEY) || new Set(keys).size !== keys.length) return [...errors, "Invalid or missing configuration manifest"];
  const names = new Set(keys);
  for (const key of ["AUTH_SECRET", "DATABASE_URL", "DIRECT_URL"]) if (!names.has(key)) errors.push("Missing required managed key: " + key);
  const values = new Map();
  for (const key of keys) {
    if (typeof env[key] !== "string" || !env[key]) errors.push("Missing managed value: " + key);
    else values.set(key, env[key]);
  }
  for (const key of ROLLOUT_KEYS) if (env[key] && !names.has(key)) errors.push("Unmanaged release variable: " + key);
  try {
    if (!equalAttestation(attest(values), env[ATTESTATION_KEY])) errors.push("Deployment configuration attestation mismatch");
  } catch { errors.push("Cannot verify deployment configuration attestation"); }
  return errors;
}
