/** An optional optimistic account binding, never an identity credential.
 * Authenticated identity remains server-authoritative; a stale client must
 * not submit the previous account's data under a newly authenticated session.
 * Legacy callers which do not yet bind an actor retain their existing gate.
 */
export function expectedActorMatches(request: Request, userId: string): boolean {
  const expected = request.headers.get("x-orire-actor");
  return expected === null || expected === userId;
}

export function fetchForActor(actorId: string | null | undefined, input: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  if (actorId) headers.set("X-Orire-Actor", actorId);
  return fetch(input, { ...init, headers });
}
