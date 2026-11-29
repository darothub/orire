import { NextResponse, type NextRequest } from "next/server";
import { v4Enabled } from "@/lib/v4/flags";
import { CLASSIC_COOKIE } from "@/lib/v4/cookies";
import { decideHome } from "@/lib/v4/enter";

/**
 * Runs before the home page renders, so a signed-in v4 account never sees the old workspace paint
 * first. Anonymous visitors still get the static landing page. The full gate (verified email, plan,
 * beta list) runs in /enter, because the session cookie alone can't tell us that.
 */
export function proxy(req: NextRequest) {
  const decision = decideHome({
    search: req.nextUrl.search,
    v4On: v4Enabled(),
    cookieNames: req.cookies.getAll().map((c) => c.name),
  });
  if (decision === "enter") return NextResponse.redirect(new URL(`/enter${req.nextUrl.search}`, req.url));
  if (decision === "remember-classic") {
    const res = NextResponse.next();
    res.cookies.set(CLASSIC_COOKIE, "1", { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
    return res;
  }
  return NextResponse.next();
}

export const config = { matcher: "/" };
