"use client";

import { useSyncExternalStore } from "react";
import { V4_BASE, V4_NAV, V4_PLAN_HREF, V4_STUDIO_HREF, studioTabFor } from "./nav";

const KEY = "orire-v4-return";
const within = (path: string, base: string) => path === base || path.startsWith(base + "/") || path.startsWith(base + "?");

/** A workspace path that is safe to return to, or null. Never an outside address or the plan pages themselves. */
export function returnPath(value: string | null | undefined): string | null {
  if (!value || value.length > 300 || /[\\\s]|\/\//.test(value)) return null;
  return within(value, V4_BASE) && !within(value, V4_PLAN_HREF) ? value : null;
}

/** Remember the screen being left for plans, pricing or a public page. Per tab, and never a CV or job. */
export function rememberScreen(path: string): void {
  const safe = returnPath(path);
  if (!safe) return;
  try { sessionStorage.setItem(KEY, safe); } catch { /* Storage is unavailable: links fall back to Home. */ }
}

function read(): string | null {
  try { return returnPath(sessionStorage.getItem(KEY)); } catch { return null; }
}
const subscribe = () => () => {};

/** The last workspace screen in this tab; null on the server and in a fresh tab. */
export const useReturnPath = () => useSyncExternalStore(subscribe, read, () => null);

export function screenLabel(path: string): string {
  const pathname = path.split("?")[0];
  if (within(pathname, V4_STUDIO_HREF)) return `CV Studio · ${studioTabFor(pathname).label}`;
  return V4_NAV.find(n => n.href === pathname)?.label ?? "Orire";
}
