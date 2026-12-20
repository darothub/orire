/**
 * Trial runner for the CV coach against real models.
 *   npm run coach:trial -- [prefix…]
 * Reads .trial/NN-name.cv.txt + .trial/NN-name.jd.txt, runs the same loop the UI
 * drives (analyse → rewrite → critique ↔ rewrite), and writes .trial/NN-name.report.md.
 * Needs OPENAI_API_KEY (or ANTHROPIC_API_KEY) in the environment. Answers are NOT
 * invented: questions are recorded so a person can answer them in a second pass.
 */
import fs from "node:fs";
import path from "node:path";
import type { CVData } from "@/lib/cv/schema";
import { parseCVText } from "@/lib/ingest/parse";
import { runAnalysis, type AnalysisResult, runCritique, runRewrite, type AgentCaller, type AgentName } from "@/lib/ai/server/agentPipeline";
import { DETERMINISTIC } from "@/lib/ai/server/providerCall";
import { runRoutedWithFailover } from "@/lib/ai/server/failover";
import { MAX_CRITIC_ROUNDS, sanitizeAnswers, shouldContinue } from "@/lib/ai/agents";
import { isBetterDraft } from "@/lib/ai/coachLoop";
import { diffCv } from "@/lib/ai/cvDiff";

const DIR = path.resolve(".trial");

function loadEnv() {
  for (const f of [".env.local", ".env"]) {
    const p = path.resolve(f);
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, "utf8").split("\n")) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  }
}

const task: Record<AgentName, "agent-analyze" | "agent-rewrite"> = {
  analyst: "agent-analyze",
  gap: "agent-analyze",
  elicitor: "agent-analyze",
  critic: "agent-analyze",
  rewriter: "agent-rewrite",
};

let calls = 0;
const call: AgentCaller = async (agent, system, user) => {
  calls += 1;
  const served = await runRoutedWithFailover(task[agent], { system, user, opts: { ...DETERMINISTIC, maxTokens: 2048 } });
  return served.call;
};

function toCV(text: string): CVData {
  const p = parseCVText(text);
  return {
    basics: { fullName: "", title: "", email: "", phone: "", location: "", summary: "", links: [], ...p.basics },
    experience: p.experience,
    education: p.education,
    skills: p.skills,
    projects: p.projects,
    certifications: p.certifications,
    order: ["summary", "experience", "education", "skills", "projects", "certifications"],
  };
}

const q = (s: unknown) => "```json\n" + JSON.stringify(s, null, 2) + "\n```";

/** .trial/answers.txt: "## NN-name" sections of "qN: answer" lines. */
function loadAnswers(name: string): Record<string, string> | null {
  const p = path.join(DIR, "answers.txt");
  if (!fs.existsSync(p)) return null;
  const sec = fs.readFileSync(p, "utf8").split(/^## /m).find((s) => s.startsWith(name));
  if (!sec) return null;
  return Object.fromEntries([...sec.matchAll(/^(q\d+):\s*(.+)$/gm)].map((m) => [m[1], m[2].trim()]));
}

/** Reuse the first pass's analysis so the answers line up with the questions that were asked. */
function savedAnalysis(name: string): AnalysisResult {
  const t = fs.readFileSync(path.join(DIR, `${name}.report.md`), "utf8");
  const block = (head: string) => JSON.parse(t.split(head)[1].match(/```json\n([\s\S]*?)```/)![1]);
  return { ok: true, profile: block("## Ideal profile"), report: block("## Gap report"), questions: block("## Questions asked") };
}

async function trial(name: string, useAnswers: boolean): Promise<string> {
  const cvText = fs.readFileSync(path.join(DIR, `${name}.cv.txt`), "utf8");
  const jd = fs.readFileSync(path.join(DIR, `${name}.jd.txt`), "utf8");
  const cv = toCV(cvText);
  const out: string[] = [`# ${name}`, ``, `Parsed: ${cv.experience.length} roles, ${cv.experience.reduce((n, e) => n + e.highlights.length, 0)} bullets, ${cv.skills.length} skill groups, ${cv.education.length} education`, ``];
  const before = calls;

  const a = useAnswers ? savedAnalysis(name) : await runAnalysis(cv, jd, call);
  if (!a.ok) return out.concat(`**Analysis failed** (${a.agent}): ${a.message}`).join("\n");
  out.push(`## Ideal profile`, q(a.profile), `## Gap report`, q(a.report), `## Questions asked (${a.questions.length})`, q(a.questions));

  const raw = useAnswers ? loadAnswers(name) : null;
  if (useAnswers && !raw) return out.concat("No answers for this pair.").join("\n");
  const answers = sanitizeAnswers(
    a.questions.filter((x) => raw?.[x.id]).map((x) => ({ questionId: x.id, question: x.prompt, answer: raw![x.id] })),
  );
  if (useAnswers) out.push(`## Answers used (${answers.length})`, q(answers));
  const base = await runRewrite(cv, jd, a.profile, a.report, answers, call);
  if (!base.ok) return out.concat(`**Rewrite failed** (${base.agent}): ${base.message}`).join("\n");
  let best = base;
  const rounds: string[] = [];
  for (let round = 1; round <= MAX_CRITIC_ROUNDS; round++) {
    const rev = await runCritique(best.cv, jd, a.profile, call);
    if (!rev.ok) { rounds.push(`critic failed: ${rev.message}`); break; }
    rounds.push(`round ${round} critique: ${JSON.stringify(rev.critique)}`);
    if (!shouldContinue(rev.critique, round - 1)) break;
    const next = await runRewrite(cv, jd, a.profile, a.report, answers, call, { critique: rev.critique, previousDraft: best.cv });
    if (!next.ok) { rounds.push(`rewrite failed: ${next.message}`); break; }
    const qual = (r: typeof best) => ({ warnings: r.warnings.length, atsScore: r.ats.after.score });
    const better = isBetterDraft(qual(best), qual(next));
    rounds.push(`round ${round} draft ${better ? "kept" : "discarded"}: warnings ${best.warnings.length}→${next.warnings.length}, ATS ${best.ats.after.score}→${next.ats.after.score}`);
    if (!better) break;
    best = next;
  }
  out.push(
    `## Result (${useAnswers ? "with answers" : "no answers supplied"})`,
    `ATS before ${base.ats.before.score}% → after ${best.ats.after.score}% · grounding ${JSON.stringify(best.grounding)}`,
    ``, `### Guard warnings (${best.warnings.length})`, ...best.warnings.map((w) => `- ${w}`),
    ``, `### Changes the user would review (${diffCv(cv, best.cv).length})`,
    ...diffCv(cv, best.cv).map((c) => `- ${JSON.stringify(c)}`),
    ``, `### Critic loop`, ...rounds.map((r) => `- ${r}`),
    ``, `Model calls: ${calls - before}`,
  );
  return out.join("\n");
}

async function main() {
  // A harmless discovery/smoke path: do not read credentials or CV fixtures,
  // and do not call a live provider just to verify the command is runnable.
  if (process.argv.includes("--help") || process.argv.includes("-h")) {
    console.log("Usage: npm run coach:trial -- [--answers] [prefix…]");
    console.log("Runs selected .trial CV/JD pairs with real models. Requires a configured provider key.");
    console.log("Use --answers to reuse a saved analysis and supplied answers.");
    return;
  }
  loadEnv();
  if (!process.env.OPENAI_API_KEY && !process.env.ANTHROPIC_API_KEY) {
    console.error("Set OPENAI_API_KEY (or ANTHROPIC_API_KEY) in the environment or .env.local.");
    process.exit(1);
  }
  const useAnswers = process.argv.includes("--answers");
  const want = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const names = fs.readdirSync(DIR).filter((f) => f.endsWith(".cv.txt")).map((f) => f.replace(".cv.txt", "")).filter((n) => want.length === 0 || want.some((w) => n.startsWith(w))).sort();
  for (const n of names) {
    if (!fs.existsSync(path.join(DIR, `${n}.jd.txt`))) { console.log(`skip ${n}: no jd`); continue; }
    process.stdout.write(`${n} … `);
    const t = Date.now();
    try {
      fs.writeFileSync(path.join(DIR, useAnswers ? `${n}.answers.report.md` : `${n}.report.md`), await trial(n, useAnswers));
      console.log(`done ${((Date.now() - t) / 1000).toFixed(0)}s`);
    } catch (e) {
      console.log(`error: ${(e as Error).message}`);
    }
  }
  console.log(`total model calls: ${calls}`);
}

void main();
