"use client";

import Link from "next/link";
import { useMemo } from "react";
import { Card } from "@/components/ui/Card";
import { Pill } from "@/components/ui/Pill";
import { useTargetStore, isIdealStale } from "@/lib/store/targetStore";
import { jdKeywords } from "@/lib/ai/simulate";
import { useHydrated } from "@/lib/v4/useHydrated";
import { V4_COVER_LETTER_HREF, V4_INTERVIEW_HREF, V4_REFINE_HREF, V4_SIMULATE_HREF } from "@/lib/v4/nav";
import { StudioWorkspaceJob } from "./StudioWorkspaceJob";
import { V4ToolHero, wordCount } from "./V4ToolHero";

const MIN_WORDS = 40;
const USES = [
  { href: V4_SIMULATE_HREF, title: "Simulate", body: "Compare your CV with an ideal candidate." },
  { href: V4_REFINE_HREF, title: "Refine", body: "Tailor your CV to this role." },
  { href: V4_INTERVIEW_HREF, title: "Interview", body: "Practise answers for this role." },
  { href: V4_COVER_LETTER_HREF, title: "Cover letter", body: "Write a letter for this role." },
] as const;

/** The Studio's job description, edited in one place and shared by every tool. */
export function V4JobDescription() {
  const hydrated = useHydrated();
  const jd = useTargetStore((s) => s.jd);
  const setJd = useTargetStore((s) => s.setJd);
  const ideal = useTargetStore((s) => s.ideal);
  const stale = useTargetStore(isIdealStale);
  const label = useTargetStore((s) => (isIdealStale(s) ? "" : s.label));
  const words = wordCount(jd);
  const terms = useMemo(() => {
    if (words < 15) return [];
    return [...new Set(jdKeywords(jd, 24).map((t) => t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}+#]+$/gu, "")).filter((t) => t.length > 2))].slice(0, 18);
  }, [jd, words]);

  if (!hydrated) return null;
  const hint = !words ? "Paste the whole posting, including responsibilities and requirements."
    : words < MIN_WORDS ? `Add a little more detail — ${MIN_WORDS - words} more words gives better results.`
    : "Looks complete. Changes apply to every Studio tool straight away.";

  return (
    <div className="v4-stack v4-jobdesc">
      <V4ToolHero
        eyebrow="Job description"
        title={words ? label || "Your target role" : "Add the role you’re targeting"}
        sub="Paste the job posting once. Simulate, Refine, Interview, Cover Letter and Copilot all use it."
        chips={<>
          <Pill tone={words >= MIN_WORDS ? "offer" : "neutral"}>{words} {words === 1 ? "word" : "words"}</Pill>
          {ideal && <Pill tone={stale ? "interview" : "applied"}>{stale ? "Changed since the last simulation" : "Simulated"}</Pill>}
        </>}
      />
      <div className="v4-jobdesc-grid">
        <Card pad className="v4-jobdesc-editor">
          <div className="v4-form">
            <label>
              Job description
              <textarea rows={16} value={jd} onChange={(e) => setJd(e.target.value)} placeholder="Paste the full job posting here." />
              <span className="v4-hint" role="status">{hint}</span>
            </label>
            <StudioWorkspaceJob />
          </div>
        </Card>
        <aside className="v4-jobdesc-side">
          <Card pad>
            <h2 className="v4-h2">Key terms</h2>
            {terms.length ? (
              <>
                <p className="v4-muted">The words this posting repeats most. Show the ones you really have in your CV.</p>
                <div className="v4-skillchips v4-jobdesc-terms">{terms.map((t) => <span key={t}>{t}</span>)}</div>
              </>
            ) : <p className="v4-muted">Key terms appear here once you add the job description.</p>}
          </Card>
          <Card pad>
            <h2 className="v4-h2">Use it in</h2>
            <ul className="v4-jobdesc-uses">
              {USES.map((u) => (
                <li key={u.href}>
                  <Link href={u.href}>
                    <span><b>{u.title}</b><small>{u.body}</small></span>
                    <span aria-hidden>→</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </aside>
      </div>
    </div>
  );
}
