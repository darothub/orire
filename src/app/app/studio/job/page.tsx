import { V4JobDescription } from "@/components/v4/V4JobDescription";
import { requireV4Access, v4Metadata } from "@/lib/v4/access";

export const dynamic = "force-dynamic";
export const metadata = v4Metadata("Job description");

export default async function V4JobDescriptionPage() {
  await requireV4Access();
  return <V4JobDescription />;
}
