"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { useReturnPath } from "@/lib/v4/returnPath";

/** The one "Back to Orire" link: signed-in people return to the screen they left, everyone else to the home page. */
export function BackToOrire({ className }: { className?: string }) {
  const { status } = useSession();
  const path = useReturnPath();
  return <Link href={(status === "authenticated" && path) || "/"} className={className}>← Back to Orire</Link>;
}
