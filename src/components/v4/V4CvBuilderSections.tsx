"use client";

import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type ComponentType, type HTMLInputTypeAttribute, type KeyboardEvent, type ReactNode } from "react";
import { AutoTextarea } from "@/components/editor/AutoTextarea";
import { analyzeBullet } from "@/lib/cv/coach";
import { insertBlankAfter } from "@/lib/cv/highlights";
import { moveAt, moveById } from "@/lib/cv/reorder";
import {
  SECTION_LABELS, emptyCertification, emptyEducation, emptyExperience, emptyLink, emptyProject, emptySkillGroup,
  type SectionKey, type SkillGroup,
} from "@/lib/cv/schema";
import { useCVStore } from "@/lib/store/cvStore";
import { entryName, fieldId, newSkills, type BuilderStep, type FixTarget } from "@/lib/v4/cvBuilder";

const focusSoon = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.focus());
const period = (start?: string, end?: string, current?: boolean) =>
  [start?.trim(), current ? "Present" : end?.trim()].filter(Boolean).join(" – ");

export interface BulletsProps { owner: string; items: string[]; onChange: (next: string[]) => void; placeholder: string }

/**
 * The form for one step, in Create and in the Studio's Details. Every field writes straight to the
 * working CV, so the preview is live. Details passes its own bullet list, with the Improve action.
 */
export function BuilderSection({ step, target, bullets = Bullets }: { step: Exclude<BuilderStep, "review">; target: FixTarget | null; bullets?: ComponentType<BulletsProps> }) {
  if (step === "contact") return <ContactForm />;
  return (
    <>
      <HiddenNotice section={step} />
      {step === "summary" ? <SummaryForm />
        : step === "skills" ? <SkillsForm />
        : step === "experience" ? <ExperienceForm target={target} bullets={bullets} />
        : step === "education" ? <EducationForm target={target} />
        : step === "projects" ? <ProjectsForm target={target} bullets={bullets} />
        : <CertificationsForm target={target} />}
    </>
  );
}

/** A section switched off in the Studio would take input but never print, so say so. */
function HiddenNotice({ section }: { section: SectionKey }) {
  const visible = useCVStore((s) => s.cv.order.includes(section));
  const toggleSection = useCVStore((s) => s.toggleSection);
  if (visible) return null;
  return (
    <p className="v4-note">
      <span>{SECTION_LABELS[section]} is hidden on this CV.</span>
      <button type="button" className="or-btn" onClick={() => toggleSection(section)}>Show it</button>
    </p>
  );
}

/** `wide` takes the full row; `grows` wraps long text instead of cutting it off, but never holds a line break. */
function Field({ owner, name, label, value, onChange, placeholder, type = "text", autoComplete, disabled, wide, grows }: {
  owner: string; name: string; label: string; value: string | undefined; onChange: (value: string) => void;
  placeholder?: string; type?: HTMLInputTypeAttribute; autoComplete?: string; disabled?: boolean; wide?: boolean; grows?: boolean;
}) {
  return (
    <label className={wide ? "wide" : undefined} data-field={name}>
      {label}
      {grows ? (
        <AutoTextarea id={fieldId(owner, name)} value={value ?? ""} placeholder={placeholder} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
          onChange={(e) => onChange(e.target.value.replace(/\s*\n\s*/g, " "))} />
      ) : <input id={fieldId(owner, name)} type={type} value={value ?? ""} placeholder={placeholder} autoComplete={autoComplete ?? "off"} disabled={disabled} onChange={(e) => onChange(e.target.value)} />}
    </label>
  );
}

function ContactForm() {
  const basics = useCVStore((s) => s.cv.basics);
  const setBasics = useCVStore((s) => s.setBasics);
  const setLinks = (links: typeof basics.links) => setBasics({ links });
  const patchLink = (id: string, patch: { label?: string; url?: string }) =>
    setLinks(basics.links.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  function addLink() {
    const link = emptyLink();
    setLinks([...basics.links, link]);
    focusSoon(fieldId(link.id, "label"));
  }
  return (
    <div className="v4-cvb-stack">
      <div className="v4-cvb-fields">
        <Field owner="contact" name="fullName" label="Full name" value={basics.fullName} onChange={(fullName) => setBasics({ fullName })} autoComplete="name" />
        <Field owner="contact" name="title" label="Job title you want" value={basics.title} onChange={(title) => setBasics({ title })} placeholder="Product Designer" />
        <Field owner="contact" name="email" label="Email" type="email" value={basics.email} onChange={(email) => setBasics({ email })} placeholder="name@example.com" autoComplete="email" />
        <Field owner="contact" name="phone" label="Phone" type="tel" value={basics.phone} onChange={(phone) => setBasics({ phone })} autoComplete="tel" />
        <Field owner="contact" name="location" label="City and country" value={basics.location} onChange={(location) => setBasics({ location })} placeholder="Porto, Portugal" wide />
      </div>
      <div className="v4-cvb-stack" role="group" aria-label="Links">
        {basics.links.map((l) => (
          <div key={l.id} className="v4-cvb-linkrow">
            <Field owner={l.id} name="label" label="Link name" value={l.label} onChange={(label) => patchLink(l.id, { label })} placeholder="LinkedIn" />
            <Field owner={l.id} name="url" label="Address" type="url" value={l.url} onChange={(url) => patchLink(l.id, { url })} placeholder="linkedin.com/in/yourname" />
            <button type="button" className="v4-iconbtn" aria-label={`Remove ${l.label || "link"}`} onClick={() => setLinks(basics.links.filter((x) => x.id !== l.id))}>×</button>
          </div>
        ))}
        <button type="button" className="or-btn v4-cvb-add" onClick={addLink}>+ Add a link</button>
      </div>
    </div>
  );
}

function SummaryForm() {
  const summary = useCVStore((s) => s.cv.basics.summary);
  const setBasics = useCVStore((s) => s.setBasics);
  const words = summary.trim() ? summary.trim().split(/\s+/).length : 0;
  return (
    <div className="v4-cvb-fields">
      <label className="wide">
        Summary
        <AutoTextarea id={fieldId("summary", "text")} className="v4-cvb-long" value={summary} onChange={(e) => setBasics({ summary: e.target.value })}
          placeholder="Product designer with six years of experience in onboarding and growth. Looking for a senior role in a small team." />
        <span className="v4-hint">{words} {words === 1 ? "word" : "words"}. Between 30 and 80 reads well.</span>
      </label>
    </div>
  );
}

function SkillsForm() {
  const skills = useCVStore((s) => s.cv.skills);
  const setSkills = useCVStore((s) => s.setSkills);
  // A first group to type into. It joins the CV with its first skill, so an untouched one is never saved.
  const [blank] = useState<SkillGroup>(() => ({ ...emptySkillGroup(), category: "Skills" }));
  const groups = skills.length ? skills : [blank];
  const all = groups.flatMap((g) => g.items);
  const update = (id: string, patch: Partial<SkillGroup>) => setSkills(groups.map((g) => (g.id === id ? { ...g, ...patch } : g)));
  function addGroup() {
    const group = emptySkillGroup();
    setSkills([...groups, group]);
    focusSoon(fieldId(group.id, "category"));
  }
  return (
    <div className="v4-cvb-stack">
      {groups.map((g) => (
        <SkillGroupCard key={g.id} group={g} existing={all} onChange={(patch) => update(g.id, patch)}
          onRemove={groups.length > 1 ? () => setSkills(groups.filter((x) => x.id !== g.id)) : undefined} />
      ))}
      <button type="button" className="or-btn v4-cvb-add" onClick={addGroup}>+ Add a skill group</button>
    </div>
  );
}

function SkillGroupCard({ group, existing, onChange, onRemove }: { group: SkillGroup; existing: string[]; onChange: (patch: Partial<SkillGroup>) => void; onRemove?: () => void }) {
  const [draft, setDraft] = useState("");
  const name = group.category.trim() || "this group";
  function add() {
    const added = newSkills(draft, existing);
    if (added.length) onChange({ items: [...group.items, ...added] });
    setDraft("");
  }
  return (
    <div className="v4-cvb-entry open">
      <div className="v4-cvb-body">
        <div className="v4-cvb-linkrow">
          <Field owner={group.id} name="category" label="Group name" value={group.category} onChange={(category) => onChange({ category })} placeholder="Tools, Languages…" wide />
          {onRemove && <button type="button" className="v4-iconbtn" aria-label={`Remove ${name}`} onClick={onRemove}>×</button>}
        </div>
        {group.items.length > 0 && (
          <ul className="v4-cvb-skills" aria-label={`Skills in ${name}`}>
            {group.items.map((s, i) => (
              <li key={`${s}-${i}`}>{s}<button type="button" aria-label={`Remove ${s}`} onClick={() => onChange({ items: group.items.filter((_, x) => x !== i) })}>×</button></li>
            ))}
          </ul>
        )}
        {/* Leaving the box adds what was typed, so a skill is never lost by moving on. The short wait
            keeps the layout still while the click that caused the blur lands. */}
        <form className="v4-cvb-skilladd" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <input id={fieldId(group.id, "newSkill")} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={(e) => { if (draft.trim() && !e.currentTarget.form?.contains(e.relatedTarget)) setTimeout(add, 200); }} aria-label={`Add skills to ${name}`} placeholder="Java, SQL, Excel" autoComplete="off" />
          <button type="submit" className="or-btn">Add</button>
        </form>
      </div>
    </div>
  );
}

interface EntryListProps<T extends { id: string }> {
  items: T[];
  setItems: (next: T[]) => void;
  create: () => T;
  /** What one entry is called, e.g. "role". */
  noun: string;
  nameOf: (item: T) => string;
  metaOf: (item: T) => string;
  /** Field focused when an entry is added. */
  firstField: string;
  target: FixTarget | null;
  children: (item: T, patch: (change: Partial<T>) => void) => ReactNode;
}

/** Cards for a repeating section: one open at a time, with reorder, remove and undo. */
function EntryList<T extends { id: string }>({ items, setItems, create, noun, nameOf, metaOf, firstField, target, children }: EntryListProps<T>) {
  const [openId, setOpenId] = useState<string | null>(target?.entryId ?? items[0]?.id ?? null);
  const [removed, setRemoved] = useState<{ item: T; index: number } | null>(null);

  function add() {
    const item = create();
    setItems([...items, item]);
    setOpenId(item.id);
    focusSoon(fieldId(item.id, firstField));
  }
  function remove(item: T, index: number) {
    setItems(items.filter((x) => x.id !== item.id));
    setRemoved({ item, index });
  }
  function undo() {
    if (!removed) return;
    setItems([...items.slice(0, removed.index), removed.item, ...items.slice(removed.index)]);
    setOpenId(removed.item.id);
    setRemoved(null);
  }

  return (
    <div className="v4-cvb-stack">
      {items.map((item, index) => {
        const open = item.id === openId;
        const name = nameOf(item);
        const bodyId = fieldId(item.id, "body");
        return (
          <div key={item.id} className={`v4-cvb-entry${open ? " open" : ""}`}>
            <div className="v4-cvb-entryhead">
              <button type="button" className="v4-cvb-toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpenId(open ? null : item.id)}>
                <b>{name}</b>
                <small>{metaOf(item) || (open ? "" : "Tap to edit")}</small>
              </button>
              <button type="button" className="v4-iconbtn" aria-label={`Move ${name} up`} disabled={index === 0} onClick={() => setItems(moveById(items, item.id, -1))}>↑</button>
              <button type="button" className="v4-iconbtn" aria-label={`Move ${name} down`} disabled={index === items.length - 1} onClick={() => setItems(moveById(items, item.id, 1))}>↓</button>
              <button type="button" className="v4-iconbtn" aria-label={`Remove ${name}`} onClick={() => remove(item, index)}>×</button>
            </div>
            <div id={bodyId} className="v4-cvb-body" hidden={!open}>
              {open && children(item, (change) => setItems(items.map((x) => (x.id === item.id ? { ...x, ...change } : x))))}
            </div>
          </div>
        );
      })}
      {removed && (
        <p className="v4-note" role="status">
          <span>Removed {nameOf(removed.item)}.</span>
          <button type="button" className="or-btn" onClick={undo}>Undo</button>
        </p>
      )}
      <button type="button" className="or-btn v4-cvb-add" onClick={add}>+ Add {items.length ? "another" : "your first"} {noun}</button>
    </div>
  );
}

/** Bullet editor. Enter adds one below, Backspace on an empty one removes it, pasted lines become bullets. */
function Bullets({ owner, items, onChange, placeholder }: BulletsProps) {
  const id = (i: number) => fieldId(owner, `bullet-${i}`);
  const pending = useRef<number | null>(null);
  useEffect(() => {
    // Keep waiting until the bullet is on the page: an earlier render's effect can run first.
    const field = pending.current === null ? null : document.getElementById(id(pending.current));
    if (!field) return;
    pending.current = null;
    field.focus();
  });
  const set = (i: number, value: string) => onChange(items.map((b, x) => (x === i ? value : b)));
  function removeAt(i: number) {
    pending.current = Math.max(0, i - 1);
    onChange(items.filter((_, x) => x !== i));
  }
  function add(after: number) {
    pending.current = after + 1;
    onChange(after < 0 ? [""] : insertBlankAfter(items, after));
  }
  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>, i: number) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") { e.preventDefault(); add(i); }
    else if (e.key === "Backspace" && !items[i]) { e.preventDefault(); removeAt(i); }
  }
  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>, i: number) {
    const lines = e.clipboardData.getData("text").split(/\r?\n/).map((l) => l.replace(/^\s*[•●▪*–-]\s+/, "").trim()).filter(Boolean);
    if (lines.length < 2 || items[i].trim()) return;
    e.preventDefault();
    pending.current = i + lines.length - 1;
    onChange([...items.slice(0, i), ...lines, ...items.slice(i + 1)]);
  }
  return (
    <div className="v4-cvb-stack v4-cvb-bullets" role="group" aria-label="What you did and achieved">
      <span className="v4-hint">What you did and achieved. Start with a verb, and add a number where you can.</span>
      {items.map((value, i) => (
        <div key={i} className="v4-cvb-bullet">
          <AutoTextarea id={id(i)} value={value} aria-label={`Bullet ${i + 1}`} placeholder={placeholder}
            onChange={(e) => set(i, e.target.value)} onKeyDown={(e) => onKeyDown(e, i)} onPaste={(e) => onPaste(e, i)} />
          <button type="button" className="v4-iconbtn" aria-label={`Move bullet ${i + 1} up`} disabled={i === 0} onClick={() => onChange(moveAt(items, i, -1))}>↑</button>
          <button type="button" className="v4-iconbtn" aria-label={`Remove bullet ${i + 1}`} onClick={() => removeAt(i)}>×</button>
          <BulletFlags text={value} />
        </div>
      ))}
      <button type="button" id={fieldId(owner, "addBullet")} className="or-btn v4-cvb-add" onClick={() => add(items.length - 1)}>+ Add a bullet</button>
    </div>
  );
}

/** Writing hints from the on-device coach: no AI call, no allowance. */
function BulletFlags({ text }: { text: string }) {
  const flags = useMemo(() => (text.trim().split(/\s+/).length > 3 ? analyzeBullet(text) : []), [text]);
  if (!flags.length) return null;
  return <ul className="v4-cvb-flags">{flags.map((f) => <li key={f.id}><b>{f.label}</b> {f.hint}</li>)}</ul>;
}

function ExperienceForm({ target, bullets: BulletList }: { target: FixTarget | null; bullets: ComponentType<BulletsProps> }) {
  const items = useCVStore((s) => s.cv.experience);
  const setItems = useCVStore((s) => s.setExperience);
  return (
    <EntryList items={items} setItems={setItems} create={emptyExperience} noun="role" nameOf={entryName.experience} metaOf={(e) => period(e.startDate, e.endDate, e.current)} firstField="role" target={target}>
      {(e, patch) => (
        <>
          <div className="v4-cvb-fields">
            <Field owner={e.id} name="role" label="Job title" value={e.role} onChange={(role) => patch({ role })} placeholder="Senior Designer" />
            <Field owner={e.id} name="company" label="Company" value={e.company} onChange={(company) => patch({ company })} />
            <Field owner={e.id} name="startDate" label="Start" value={e.startDate} onChange={(startDate) => patch({ startDate })} placeholder="Jan 2022" />
            <Field owner={e.id} name="endDate" label="End" value={e.current ? "Present" : e.endDate} disabled={e.current} onChange={(endDate) => patch({ endDate })} placeholder="Dec 2024" />
            <Field owner={e.id} name="location" label="Location (optional)" value={e.location} onChange={(location) => patch({ location })} wide />
            <label className="v4-cvb-check wide">
              <input type="checkbox" checked={!!e.current} onChange={(ev) => patch({ current: ev.target.checked })} />
              I work here now
            </label>
          </div>
          <BulletList owner={e.id} items={e.highlights} onChange={(highlights) => patch({ highlights })} placeholder="Redesigned onboarding, lifting activation by 24%" />
        </>
      )}
    </EntryList>
  );
}

function EducationForm({ target }: { target: FixTarget | null }) {
  const items = useCVStore((s) => s.cv.education);
  const setItems = useCVStore((s) => s.setEducation);
  return (
    <EntryList items={items} setItems={setItems} create={emptyEducation} noun="qualification" nameOf={entryName.education} metaOf={(e) => period(e.startDate, e.endDate)} firstField="degree" target={target}>
      {(e, patch) => (
        <div className="v4-cvb-fields">
          <Field owner={e.id} name="degree" label="Qualification" value={e.degree} onChange={(degree) => patch({ degree })} placeholder="BSc" />
          <Field owner={e.id} name="field" label="Subject (optional)" value={e.field} onChange={(field) => patch({ field })} placeholder="Computer Science" />
          <Field owner={e.id} name="institution" label="School or provider" value={e.institution} onChange={(institution) => patch({ institution })} wide />
          <Field owner={e.id} name="startDate" label="Start" value={e.startDate} onChange={(startDate) => patch({ startDate })} placeholder="2016" />
          <Field owner={e.id} name="endDate" label="End" value={e.endDate} onChange={(endDate) => patch({ endDate })} placeholder="2020" />
          <Field owner={e.id} name="details" label="Details (optional)" value={e.details} onChange={(details) => patch({ details })} placeholder="First-class honours" wide grows />
        </div>
      )}
    </EntryList>
  );
}

function ProjectsForm({ target, bullets: BulletList }: { target: FixTarget | null; bullets: ComponentType<BulletsProps> }) {
  const items = useCVStore((s) => s.cv.projects);
  const setItems = useCVStore((s) => s.setProjects);
  return (
    <EntryList items={items} setItems={setItems} create={emptyProject} noun="project" nameOf={entryName.projects} metaOf={(p) => p.role?.trim() || period(p.startDate, p.endDate)} firstField="name" target={target}>
      {(p, patch) => (
        <>
          <div className="v4-cvb-fields">
            <Field owner={p.id} name="name" label="Project name" value={p.name} onChange={(name) => patch({ name })} />
            <Field owner={p.id} name="role" label="Your role (optional)" value={p.role} onChange={(role) => patch({ role })} />
            <Field owner={p.id} name="startDate" label="Start (optional)" value={p.startDate} onChange={(startDate) => patch({ startDate })} />
            <Field owner={p.id} name="endDate" label="End (optional)" value={p.endDate} onChange={(endDate) => patch({ endDate })} />
            <Field owner={p.id} name="url" label="Link (optional)" type="url" value={p.url} onChange={(url) => patch({ url })} placeholder="github.com/you/project" wide />
          </div>
          <BulletList owner={p.id} items={p.highlights} onChange={(highlights) => patch({ highlights })} placeholder="What it does, and what came of it" />
        </>
      )}
    </EntryList>
  );
}

function CertificationsForm({ target }: { target: FixTarget | null }) {
  const items = useCVStore((s) => s.cv.certifications);
  const setItems = useCVStore((s) => s.setCertifications);
  return (
    <EntryList items={items} setItems={setItems} create={emptyCertification} noun="certification" nameOf={entryName.certifications} metaOf={(c) => c.date?.trim() ?? ""} firstField="name" target={target}>
      {(c, patch) => (
        <div className="v4-cvb-fields">
          <Field owner={c.id} name="name" label="Name" value={c.name} onChange={(name) => patch({ name })} wide grows />
          <Field owner={c.id} name="issuer" label="Issued by (optional)" value={c.issuer} onChange={(issuer) => patch({ issuer })} />
          <Field owner={c.id} name="date" label="Date (optional)" value={c.date} onChange={(date) => patch({ date })} placeholder="2024" />
          <Field owner={c.id} name="url" label="Link (optional)" type="url" value={c.url} onChange={(url) => patch({ url })} wide />
        </div>
      )}
    </EntryList>
  );
}
