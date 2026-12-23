import { V4CvBuilder } from "@/components/v4/V4CvBuilder";
import { requireV4Access, v4Metadata } from "@/lib/v4/access";

export const dynamic = "force-dynamic";
export const metadata = v4Metadata("Create CV");

/** Open to every plan: building and saving a CV uses no AI and no plan allowance. */
export default async function V4CreateCvPage() {
  await requireV4Access();
  return <V4CvBuilder />;
}
