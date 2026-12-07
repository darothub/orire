import { NextResponse } from "next/server";
import { hashPassword, validatePassword } from "@/lib/auth/password";
import { resetPasswordWithToken } from "@/lib/auth/reset";

/**
 * Completes the forgot-password flow: exchange a valid reset token for a new
 * password. Tokens are single-use and expire after 1 hour.
 */
export async function POST(req: Request) {
  let token = "";
  let password = "";
  try {
    const body = (await req.json()) as { token?: string; password?: string };
    token = String(body?.token ?? "").trim();
    password = String(body?.password ?? "");
  } catch {
    return NextResponse.json({ error: "Malformed request." }, { status: 400 });
  }

  if (!token) {
    return NextResponse.json({ error: "Missing reset token." }, { status: 400 });
  }
  const weak = validatePassword(password);
  if (weak) {
    return NextResponse.json({ error: weak }, { status: 400 });
  }

  const updated = await resetPasswordWithToken(token, await hashPassword(password));
  if (!updated) {
    return NextResponse.json(
      { error: "This reset link is invalid or has expired. Request a new one." },
      { status: 400 },
    );
  }

  return NextResponse.json({ ok: true });
}
