import { CLASSIC_COOKIE } from "./cookies";
import { V4_HOME_HREF, V4_PLAN_HREF } from "./nav";

/**
 * Whether this browser chose to stay on the current ("classic") Orire (a cookie, so the proxy can read it).
 * Signed-in people who can use v4 are sent to /app before the home page renders unless they chose this.
 * Opening any v4 page clears the choice, so it is always one click to go either way.
 */
export function classicChosen(): boolean {
  return document.cookie.split("; ").some((c) => c === `${CLASSIC_COOKIE}=1`);
}

export function setClassicChosen(on: boolean): void {
  document.cookie = on
    ? `${CLASSIC_COOKIE}=1; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`
    : `${CLASSIC_COOKIE}=; path=/; max-age=0; samesite=lax`;
}

/** True when the URL asks to stay on classic (`/?classic=1`). */
export const wantsClassic = (search: string): boolean => new URLSearchParams(search).get("classic") === "1";

/**
 * Where `/` sends a v4 account. Stripe returns to `/?billing=...` after checkout, so those
 * visits go to the plan page with the query kept, which is where the result is shown.
 */
export function v4Landing(search: string): string {
  return new URLSearchParams(search).has("billing") ? `${V4_PLAN_HREF}${search}` : V4_HOME_HREF;
}
