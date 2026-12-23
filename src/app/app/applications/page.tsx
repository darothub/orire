import { V4Applications } from "@/components/v4/V4Applications";
import { requireV4Access, v4Metadata } from "@/lib/v4/access";

export const dynamic = "force-dynamic";
export const metadata = v4Metadata("Applications");

export default async function V4ApplicationsPage() {
  await requireV4Access();
  return <V4Applications />;
}
