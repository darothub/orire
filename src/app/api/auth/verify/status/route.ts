import { NextResponse } from "next/server";
import { classicIdentity } from "@/composition/identity";

/** Current session-bound account state; never disclose a replacement email to a stale session. */
export async function GET() {
  const access = await classicIdentity.currentAccount();
  const body = access.state === "unauthenticated"
    ? { signedIn: false, verified: false }
    : { signedIn: true, verified: access.state === "verified", email: access.email };
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
}
