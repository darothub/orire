import { v4Landing } from "./classic";
import { CLASSIC_COOKIE, SKIP_COOKIE } from "./cookies";

/** Auth.js session cookie, in its http, https and chunked forms. */
export const hasSessionCookie = (names: string[]): boolean =>
  names.some((n) => /^(__Secure-)?authjs\.session-token(\.\d+)?$/.test(n));

export type HomeDecision = "pass" | "remember-classic" | "enter";

/**
 * What the proxy does with a request for `/`. Anonymous visitors, people who chose classic, accounts
 * the server already turned away, and everyone while v4 is off just get the page. A signed-in browser
 * goes to /enter, which decides with the real gate (verified email, plan, beta list).
 */
export function decideHome(o: {
  search: string;
  v4On: boolean;
  cookieNames: string[];
}): HomeDecision {
  if (new URLSearchParams(o.search).get("classic") === "1") return "remember-classic";
  if (!o.v4On) return "pass";
  if (!hasSessionCookie(o.cookieNames)) return "pass";
  if (o.cookieNames.includes(CLASSIC_COOKIE) || o.cookieNames.includes(SKIP_COOKIE)) return "pass";
  return "enter";
}

/** Where /enter sends someone: v4 when allowed, otherwise back to the home page with the query kept. */
export const enterTarget = (allowed: boolean, search: string): string => (allowed ? v4Landing(search) : `/${search}`);
