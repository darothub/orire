import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { requireV4User } from "@/lib/v4/access";
import { V4Shell } from "@/components/v4/V4Shell";

/** One authenticated workspace and one Copilot instance across all V4 routes.
 * Pages retain their individual access checks; a cached layout is not an API gate.
 */
export default async function V4Layout({ children }: { children: ReactNode }) {
  const actor = await requireV4User();
  if (!actor) notFound();
  return <V4Shell key={actor.userId} actorId={actor.userId}>{children}</V4Shell>;
}
