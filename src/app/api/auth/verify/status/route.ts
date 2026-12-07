import { NextResponse } from "next/server";
import { classicIdentity } from "@/composition/identity";

/** Current account state, using the same policy as the write gate. */
export async function GET() {
  const state = await classicIdentity.sessionIdentity();
  if (state.status === "unauthenticated") return NextResponse.json({ signedIn: false, verified: false });
  return NextResponse.json({ signedIn: true, verified: state.status === "verified", email: state.email });
}
