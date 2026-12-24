import { BackToOrire } from "@/components/BackToOrire";
import { notFound } from "next/navigation";
import { identity } from "@/composition/identity";
import { CareerDataPanel } from "@/components/privacy/CareerDataPanel";
import { CAREER_DATA_PAGE_VISIBLE } from "@/lib/legal/visibility";

export const dynamic = "force-dynamic";
export const metadata = { title: "Career Data & Privacy | Orire", robots: { index: false, follow: false } };

export default async function CareerDataPage() {
  if (!CAREER_DATA_PAGE_VISIBLE) notFound();
  const actor = await identity.requireCanonicalUser();
  return (
    <main className="career-data-page">
      <BackToOrire />
      <h1>Career Data &amp; Privacy</h1>
      <p>Manage information you have previously saved. You do not need a paid plan or enabled Copilot to access your own data.</p>
      {actor ? <CareerDataPanel /> : <p role="status">Sign in with a verified email address to manage your career data.</p>}
    </main>
  );
}
