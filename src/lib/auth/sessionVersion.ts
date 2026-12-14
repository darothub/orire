/** Pre-migration JWTs are version zero only; never upgrade old tokens. */
export function sessionVersionMatches(issued: unknown, current: number): boolean {
  const version = issued === undefined ? 0 : issued;
  return typeof version === "number" && Number.isSafeInteger(version) && version >= 0 && version === current;
}
