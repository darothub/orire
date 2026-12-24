import { V4ComparePlans } from "@/components/v4/V4ComparePlans";
import { requireV4Access, v4Metadata } from "@/lib/v4/access";

export const dynamic = "force-dynamic";
export const metadata = v4Metadata("Compare plans");

export default async function V4ComparePlansPage() {
  await requireV4Access();
  return <V4ComparePlans />;
}
