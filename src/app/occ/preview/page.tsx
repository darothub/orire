import { redirect } from "next/navigation";
import { requireV4Access, v4Metadata } from "@/lib/v4/access";
import { V4_COPILOT_HREF } from "@/lib/v4/nav";

export const dynamic = "force-dynamic";
export const metadata = v4Metadata("Copilot");

/** Historical bookmark only. The destination and this entry require V4 access. */
export default async function RetiredOccPage() {
  await requireV4Access();
  redirect(V4_COPILOT_HREF);
}
