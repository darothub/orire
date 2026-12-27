import type { CVData } from "@/lib/cv/schema";
import { diffCv, type CvChange } from "@/lib/ai/cvDiff";
import { SECTION_BULLETS_MAX, SECTION_GROUPS_MAX, type SectionChoice, type SectionChoiceRequest } from "@/lib/ai/sectionChoice";
import { requestWithBullets } from "./copilotTask";

/**
 * A request that rewrites the bullets of whole entries from material the user pasted, such as
 * "Compare the bullets under Acme with these and choose the strongest". It is one change per
 * entry, so it has no per-edit limit. "choose" needs a judgement; "replace" and "add" do not.
 */
type Mode = "choose" | "replace" | "add";
type Block = { heading: string; bullets: string[] };
type Group = { index: number; offered: string[] };
/** Answers to "which employer?" and "which role does this heading belong to?". */
export type SectionPick = { employer?: string; roles?: Record<string, number> };
export type SectionQuestion = { question: string; choices?: { label: string; pick: SectionPick }[] };
export type SectionPlan = { before: CVData; mode: Mode; ask: string; groups: Group[]; note: string };

const key = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu, " ").trim();
const marker = /^\s*(?:[-*•–‣▪]|\d{1,2}[.)])\s+/;
const jobTitle = /\b(?:engineer|developer|designer|analyst|manager|lead|architect|consultant|director|officer|specialist|scientist|administrator|coordinator|researcher|intern|teacher|nurse|accountant|assistant|associate|executive|head|founder|contractor)\b(?:\s*[(,|–-].*)?$/i;
const generic = new Set(["bank", "group", "limited", "technologies", "technology", "services", "solutions", "digital", "company", "consulting", "software", "systems", "global", "international", "university", "with", "from", "under", "bullet", "bullets", "entries", "strongest"]);

export function sectionMode(text: string): { mode: Mode; ask: string } | null {
  const ask = requestWithBullets(text);
  if (!ask || bodyLines(text).length < 2) return null;
  if (/\b(?:compare|choose|pick|select|strongest|strong(?:er)?|best|better|rank|combine|merge)\b/i.test(ask)) return { mode: "choose", ask };
  if (/\b(?:replace|swap|rewrite|update|change)\b.*\b(?:with|to|by|using)\b.*\b(?:these|this|those|below|following|new)\b/i.test(ask)) return { mode: "replace", ask };
  if (/^\W*(?:(?:please|can you|could you)\s+)*(?:add|include)\b/i.test(ask)) return { mode: "add", ask };
  return null;
}
function bodyLines(text: string) {
  return text.trim().split(/\r?\n/).slice(1).map(l => l.trim()).filter(Boolean);
}

/** Pasted bullets under the role headings they came with. */
export function pastedBlocks(text: string, roles: readonly string[]): Block[] {
  const known = new Set(roles.map(key));
  const blocks: Block[] = [{ heading: "", bullets: [] }];
  for (const line of bodyLines(text)) {
    const plain = line.replace(marker, "");
    const heading = plain.replace(/:$/, "").trim();
    const short = !marker.test(line) && !/[.;!?]$/.test(line) && heading.split(/\s+/).length <= 9;
    if (short && (known.has(key(heading)) || jobTitle.test(heading) && !/^\p{L}+(?:ed|ing)\b/iu.test(heading) && !/^(?:built|led|ran|made|won)\b/i.test(heading))) {
      blocks.push({ heading, bullets: [] });
    } else blocks.at(-1)!.bullets.push(plain);
  }
  return blocks.filter(b => b.bullets.length);
}

const label = (cv: CVData, i: number) => [cv.experience[i].role, cv.experience[i].company].filter(Boolean).join(", ");

export function planSectionRewrite(cv: CVData, text: string, pick: SectionPick = {}): { plan: SectionPlan } | SectionQuestion | null {
  const found = sectionMode(text);
  if (!found) return null;
  const { mode, ask } = found;
  const words = new Set(key(ask).split(" "));
  const all = cv.experience.map((e, index) => ({ index, name: key(e.company), role: key(e.role) }));
  const exact = all.filter(e => e.name && ` ${key(ask)} `.includes(` ${e.name} `));
  const entries = pick.employer ? all.filter(e => e.name === pick.employer) : exact.length ? exact
    : all.filter(e => e.name.split(" ").some(w => w.length >= 4 && !generic.has(w) && words.has(w)));
  if (!entries.length) {
    const names = [...new Set(cv.experience.map(e => e.company).filter(Boolean))];
    return { question: names.length
      ? `Which employer are these bullets for? Your CV has ${names.join(", ")}.`
      : "Your CV has no work experience yet, so there is nothing to compare these bullets with. Add the role in CV Studio first.",
      ...(names.length ? { choices: names.slice(0, 8).map(name => ({ label: name, pick: { ...pick, employer: key(name) } })) } : {}) };
  }
  const blocks = pastedBlocks(text, entries.map(e => cv.experience[e.index].role));
  const groups = new Map<number, string[]>();
  const put = (index: number, items: string[]) => groups.set(index, [...groups.get(index) ?? [], ...items]);
  const list = () => entries.map(e => label(cv, e.index)).join("; ");
  let note = "";
  if (entries.length === 1) {
    blocks.forEach(b => put(entries[0].index, b.bullets));
    if (blocks.some(b => b.heading && key(b.heading) !== entries[0].role)) {
      note = `Your CV has one role there (${label(cv, entries[0].index)}), so I treated every heading you pasted as part of it. Job titles and dates are unchanged.`;
    }
  } else {
    for (const block of blocks) {
      const heading = key(block.heading);
      const chosen = entries.find(e => e.index === pick.roles?.[heading]);
      if (chosen) { put(chosen.index, block.bullets); continue; }
      const same = entries.filter(e => heading && e.role === heading);
      const near = same.length ? same : entries.filter(e => heading && e.role && (` ${e.role} `.includes(` ${heading} `) || ` ${heading} `.includes(` ${e.role} `)));
      if (near.length !== 1) {
        return { question: block.heading
          ? `I couldn't match “${block.heading}” to one role. Your CV has: ${list()}. Which one is it?`
          : `Which role are these bullets for? Your CV has: ${list()}.`,
          choices: entries.slice(0, 8).map(e => ({ label: label(cv, e.index), pick: { ...pick, roles: { ...pick.roles, [heading]: e.index } } })) };
      }
      put(near[0].index, block.bullets);
    }
  }
  const planned: Group[] = [...groups].map(([index, items]) => {
    const seen = new Set(mode === "replace" ? [] : cv.experience[index].highlights.map(key));
    return { index, offered: items.filter(s => !seen.has(key(s)) && !!seen.add(key(s))) };
  });
  const tooMany = planned.length > SECTION_GROUPS_MAX || planned.some(g => g.offered.length > SECTION_BULLETS_MAX || cv.experience[g.index].highlights.length > SECTION_BULLETS_MAX);
  if (tooMany) return { question: `Send up to ${SECTION_GROUPS_MAX} roles with ${SECTION_BULLETS_MAX} bullets each at a time.` };
  if (planned.some(g => mode === "choose" ? cv.experience[g.index].highlights.filter(s => s.trim()).length + g.offered.length < 2 : !g.offered.length)) {
    return { question: "Those bullets are already in your CV, so there is nothing to change." };
  }
  return { plan: { before: cv, mode, ask, groups: planned, note } };
}

export function sectionChoiceRequest(plan: SectionPlan, jobDescription = ""): SectionChoiceRequest {
  return {
    instruction: plan.ask.slice(0, 1000), ...(jobDescription ? { jobDescription } : {}),
    groups: plan.groups.map(g => ({ role: label(plan.before, g.index).slice(0, 300),
      current: plan.before.experience[g.index].highlights.filter(s => s.trim()), offered: g.offered })),
  };
}

/** Apply whole bullet lists to a copy. `choices` is needed only when the model chose. */
export function sectionResult(plan: SectionPlan, choices?: SectionChoice[]): { after: CVData; changes: CvChange[] } {
  const after = structuredClone(plan.before);
  const why = new Map<string, string>();
  plan.groups.forEach((g, i) => {
    const entry = after.experience[g.index];
    const choice = choices?.[i];
    const before = entry.highlights;
    entry.highlights = choice ? [...choice.bullets] : plan.mode === "add" ? [...before.filter(s => s.trim()), ...g.offered] : [...g.offered];
    why.set(`exp:${g.index}`, choice
      ? `${choice.reason} Keeps ${choice.fromCv} from your CV and ${choice.fromOffer} of your ${g.offered.length} new bullets.`.trim()
      : plan.mode === "add" ? "Adds your bullets exactly as you wrote them." : "Uses your bullets exactly as you wrote them.");
  });
  return { after, changes: diffCv(plan.before, after).map(c => ({ ...c, why: why.get(c.id) })) };
}
