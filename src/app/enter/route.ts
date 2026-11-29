import { NextResponse, type NextRequest } from "next/server";
import { requireV4User } from "@/lib/v4/access";
import { SKIP_COOKIE } from "@/lib/v4/cookies";
import { enterTarget } from "@/lib/v4/enter";

export const dynamic = "force-dynamic";

/** Where the home-page proxy sends signed-in browsers: v4 if this account may use it, else the old page. */
export async function GET(req: NextRequest) {
  const allowed = Boolean(await requireV4User());
  // The home page asks this way right after someone signs in on it (no proxy hop happens then).
  if (req.headers.get("accept")?.includes("application/json")) {
    return NextResponse.json({ to: allowed ? enterTarget(true, req.nextUrl.search) : null }, { headers: { "Cache-Control": "private, no-store" } });
  }
  const res = NextResponse.redirect(new URL(enterTarget(allowed, req.nextUrl.search), req.url));
  res.headers.set("Cache-Control", "private, no-store");
  // Turned away: don't bounce through here again for a few minutes (they may verify their email meanwhile).
  if (!allowed) res.cookies.set(SKIP_COOKIE, "1", { path: "/", maxAge: 60 * 10, sameSite: "lax" });
  return res;
}
