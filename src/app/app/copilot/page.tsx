import { requireV4Access, v4Metadata } from "@/lib/v4/access";

export const dynamic = "force-dynamic";
export const metadata = v4Metadata("Career Copilot");

/** Bookmark-compatible full-screen entry. The shared layout owns the sole chat instance. */
export default async function V4CopilotPage() {
  await requireV4Access();
  return null;
}
