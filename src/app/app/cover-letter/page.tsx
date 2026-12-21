import { V4CoverLetter } from "@/components/v4/V4CoverLetter";
import { requireV4Access, v4Metadata } from "@/lib/v4/access";

export const dynamic = "force-dynamic";
export const metadata = v4Metadata("Cover Letter");

export default async function V4CoverLetterPage() {
  await requireV4Access();
  return <V4CoverLetter />;
}
