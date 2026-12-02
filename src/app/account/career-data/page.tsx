import Link from "next/link";
import { requireCanonicalUser } from "@/lib/auth/canonicalUser";
import { CareerDataPanel } from "@/components/privacy/CareerDataPanel";

export const dynamic = "force-dynamic";
export const metadata = { title: "Career Data & Privacy | Orire", robots: { index: false, follow: false } };

export default async function CareerDataPage() {
  const actor = await requireCanonicalUser();
  return (
    <main className="career-data-page">
      <Link href="/">← Back to Orire</Link>
      <h1>Career Data &amp; Privacy</h1>
      <p>Manage information you have previously saved. You do not need a paid plan or enabled Copilot to access your own data.</p>
      {actor ? <CareerDataPanel /> : <p role="status">Sign in with a verified email address to manage your career data.</p>}
    </main>
  );
}
