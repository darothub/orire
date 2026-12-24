"use client";

import Link from "next/link";
import { screenLabel, useReturnPath } from "@/lib/v4/returnPath";

/** Back to the workspace screen the user came from. Nothing in a fresh tab, where there is no such screen. */
export function V4ReturnLink() {
  const path = useReturnPath();
  return path ? <Link href={path} className="v4-link v4-return">← Back to {screenLabel(path)}</Link> : null;
}
