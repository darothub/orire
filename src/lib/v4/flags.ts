/** Server-side V4 rollout policy. Missing mode supports existing beta configurations only. */
export type V4RolloutMode = "off" | "beta" | "public";

export function v4RolloutMode(
  enabled: string | undefined = process.env.ORIRE_V4_ENABLED,
  mode: string | undefined = process.env.ORIRE_V4_ROLLOUT_MODE,
): V4RolloutMode {
  if (enabled !== "true") return "off";
  if (mode === undefined) return "beta";
  return mode === "beta" || mode === "public" ? mode : "off";
}

export function v4Enabled(
  value: string | undefined = process.env.ORIRE_V4_ENABLED,
  mode: string | undefined = process.env.ORIRE_V4_ROLLOUT_MODE,
): boolean {
  return v4RolloutMode(value, mode) !== "off";
}

export function v4EmailAllowed(
  email: string | null | undefined,
  list: string | undefined = process.env.ORIRE_V4_BETA_EMAILS,
  mode: V4RolloutMode = v4RolloutMode(),
): boolean {
  const normalized = email?.trim().toLowerCase();
  if (!normalized || mode === "off") return false;
  if (mode === "public") return true;
  return (list ?? "").split(",").map(v => v.trim().toLowerCase()).filter(Boolean).includes(normalized);
}
