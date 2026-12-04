/** Independent OCC AI kill switch; V4 authorization is enforced separately. */
export function occFeatureEnabled(envValue: string | undefined = process.env.ORIRE_OCC_ENABLED): boolean {
  return envValue === "true";
}
