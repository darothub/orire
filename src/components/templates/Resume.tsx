"use client";

import { motion } from "framer-motion";
import type { CVData, SectionKey } from "@/lib/cv/schema";
import { container, item, dateRange, normalizedHref } from "./shared";
import { CvField } from "./CvField";
import { EditableText } from "./EditableText";
import { ExperienceLocation } from "./ExperienceLocation";
import { AddBulletRow } from "./AddBulletRow";
import { useCVStore } from "@/lib/store/cvStore";
import { usePreviewEditing } from "./PreviewEditing";

export type Layout = "single" | "aside-left" | "aside-right";

/**
 * Shared, semantic resume DOM used by all themed templates.
 * Visual identity comes entirely from the theme class in `root` (see resume.css);
 * structural variety comes from `layout`. Content is data-driven (fact-grounded).
 */
export function Resume({
  cv,
  layout = "single",
  root,
}: {
  cv: CVData;
  layout?: Layout;
  root: string;
}) {
  const { basics } = cv;
  const hasAside = layout !== "single";
  const previewEdit = usePreviewEditing();
  const setBasics = useCVStore((s) => s.setBasics);
  const updateExperience = useCVStore((s) => s.updateExperience);
  const setHighlight = useCVStore((s) => s.setHighlight);
  const addHighlight = useCVStore((s) => s.addHighlight);
  const insertHighlight = useCVStore((s) => s.insertHighlight);
  const removeHighlight = useCVStore((s) => s.removeHighlight);
  const updateEducation = useCVStore((s) => s.updateEducation);
  const updateProject = useCVStore((s) => s.updateProject);
  const setProjectHighlight = useCVStore((s) => s.setProjectHighlight);
  const addProjectHighlight = useCVStore((s) => s.addProjectHighlight);
  const insertProjectHighlight = useCVStore((s) => s.insertProjectHighlight);
  const removeProjectHighlight = useCVStore((s) => s.removeProjectHighlight);
  const updateCertification = useCVStore((s) => s.updateCertification);
  const updateSkillGroup = useCVStore((s) => s.updateSkillGroup);

  const Skills = cv.skills.length && cv.order.includes("skills") ? (
    <motion.section data-cv-section="skills" variants={item} layout className="r-section r-skills-sec">
      <h2 className="r-h2">Skills</h2>
      <div className="r-skills">
        {cv.skills.map((g) => (
          <div key={g.id} data-cv-entry={g.id} className="r-skillgroup">
            <EditableText
              as="p"
              className="r-skillcat"
              value={g.category}
              placeholder="Category"
              onCommit={(v) => updateSkillGroup(g.id, { category: v })}
            />
            <div className="r-chips">
              {g.items.map((s, i) => (
                <CvField key={i} section="skills" entry={g.id} field="newSkill" className="r-chip">{s}</CvField>
              ))}
            </div>
          </div>
        ))}
      </div>
    </motion.section>
  ) : null;

  const section = (key: SectionKey) => {
    switch (key) {
      case "summary":
        return basics.summary || previewEdit ? (
          <motion.section key="summary" data-cv-section="summary" variants={item} layout className="r-section">
            <h2 className="r-h2">Profile</h2>
            <EditableText
              as="p"
              className="r-summary"
              value={basics.summary}
              placeholder="Write a short professional summary…"
              multiline
              onCommit={(v) => setBasics({ summary: v })}
            />
          </motion.section>
        ) : null;
      case "experience":
        return cv.experience.length ? (
          <motion.section key="experience" data-cv-section="experience" variants={item} layout className="r-section">
            <h2 className="r-h2">Experience</h2>
            <div className="r-list">
              {cv.experience.map((exp) => (
                <motion.div key={exp.id} data-cv-entry={exp.id} variants={item} layout className="r-role">
                  <div className="r-role-top">
                    <EditableText
                      as="p"
                      className="r-role-title"
                      value={exp.role}
                      placeholder="Role"
                      onCommit={(v) => updateExperience(exp.id, { role: v })}
                    />
                    <CvField section="experience" entry={exp.id} field="startDate" className="r-dates">{dateRange(exp.startDate, exp.endDate, exp.current)}</CvField>
                  </div>
                  <p className="r-co">
                    <EditableText
                      as="span"
                      value={exp.company}
                      placeholder="Company"
                      onCommit={(v) => updateExperience(exp.id, { company: v })}
                    />
                    <ExperienceLocation exp={exp} />
                  </p>
                  {(exp.highlights.filter(Boolean).length > 0 || previewEdit) && (
                    <>
                      <ul className="r-bullets">
                        {exp.highlights.map((h, i) =>
                          h || previewEdit ? (
                            <EditableText
                              as="li"
                              key={i}
                              value={h}
                              placeholder="Achievement…"
                              multiline
                              onCommit={(v) => setHighlight(exp.id, i, v)}
                              onEnterNew={() => insertHighlight(exp.id, i)}
                              onBackspaceEmpty={() => removeHighlight(exp.id, i)}
                            />
                          ) : null,
                        )}
                      </ul>
                      <AddBulletRow onAdd={() => addHighlight(exp.id)} />
                    </>
                  )}
                </motion.div>
              ))}
            </div>
          </motion.section>
        ) : null;
      case "education":
        return cv.education.length ? (
          <motion.section key="education" data-cv-section="education" variants={item} layout className="r-section">
            <h2 className="r-h2">Education</h2>
            <div className="r-list">
              {cv.education.map((ed) => (
                <motion.div key={ed.id} data-cv-entry={ed.id} variants={item} layout className="r-role">
                  <div className="r-role-top">
                    <p className="r-role-title">
                      <EditableText
                        as="span"
                        value={ed.degree}
                        placeholder="Degree"
                        onCommit={(v) => updateEducation(ed.id, { degree: v })}
                      />
                      {ed.field && <>{" · "}<CvField section="education" entry={ed.id} field="field">{ed.field}</CvField></>}
                    </p>
                    <CvField section="education" entry={ed.id} field="startDate" className="r-dates">{dateRange(ed.startDate, ed.endDate)}</CvField>
                  </div>
                  <EditableText
                    as="p"
                    className="r-co"
                    value={ed.institution}
                    placeholder="Institution"
                    onCommit={(v) => updateEducation(ed.id, { institution: v })}
                  />
                  {ed.details && <CvField section="education" entry={ed.id} field="details" as="p" className="r-details">{ed.details}</CvField>}
                </motion.div>
              ))}
            </div>
          </motion.section>
        ) : null;
      case "projects":
        return cv.projects.length ? (
          <motion.section key="projects" data-cv-section="projects" variants={item} layout className="r-section">
            <h2 className="r-h2">Projects</h2>
            <div className="r-list">
              {cv.projects.map((prj) => (
                <motion.div key={prj.id} data-cv-entry={prj.id} variants={item} layout className="r-role">
                  <div className="r-role-top">
                    <EditableText
                      as="p"
                      className="r-role-title"
                      value={prj.name}
                      placeholder="Project"
                      onCommit={(v) => updateProject(prj.id, { name: v })}
                    />
                    <CvField section="projects" entry={prj.id} field="startDate" className="r-dates">{dateRange(prj.startDate, prj.endDate)}</CvField>
                  </div>
                  {(prj.role || prj.url) && (
                    <p className="r-co">
                      {prj.role && <CvField section="projects" entry={prj.id} field="role">{prj.role}</CvField>}
                      {prj.role && prj.url ? " · " : ""}
                      {prj.url && (
                        <CvField section="projects" entry={prj.id} field="url" href={normalizedHref(prj.url)} className="r-link">{prj.url}</CvField>
                      )}
                    </p>
                  )}
                  {(prj.highlights.filter(Boolean).length > 0 || previewEdit) && (
                    <>
                      <ul className="r-bullets">
                        {prj.highlights.map((h, i) =>
                          h || previewEdit ? (
                            <EditableText
                              as="li"
                              key={i}
                              value={h}
                              placeholder="Detail…"
                              multiline
                              onCommit={(v) => setProjectHighlight(prj.id, i, v)}
                              onEnterNew={() => insertProjectHighlight(prj.id, i)}
                              onBackspaceEmpty={() => removeProjectHighlight(prj.id, i)}
                            />
                          ) : null,
                        )}
                      </ul>
                      <AddBulletRow onAdd={() => addProjectHighlight(prj.id)} />
                    </>
                  )}
                </motion.div>
              ))}
            </div>
          </motion.section>
        ) : null;
      case "certifications":
        return cv.certifications.length ? (
          <motion.section key="certifications" data-cv-section="certifications" variants={item} layout className="r-section">
            <h2 className="r-h2">Certifications</h2>
            <div className="r-certlist">
              {cv.certifications.map((crt) => (
                <motion.div key={crt.id} data-cv-entry={crt.id} variants={item} layout className="r-cert">
                  <div className="r-cert-main">
                    <p className="r-cert-name">
                      {crt.url ? (
                        <CvField section="certifications" entry={crt.id} field="name" href={normalizedHref(crt.url)} className="r-link">{crt.name || "Certification"}</CvField>
                      ) : (
                        <EditableText
                          as="span"
                          value={crt.name}
                          placeholder="Certification"
                          onCommit={(v) => updateCertification(crt.id, { name: v })}
                        />
                      )}
                    </p>
                    {(crt.issuer || previewEdit) && (
                      <EditableText
                        as="p"
                        className="r-cert-issuer"
                        value={crt.issuer ?? ""}
                        placeholder="Issuer"
                        onCommit={(v) => updateCertification(crt.id, { issuer: v })}
                      />
                    )}
                  </div>
                  {crt.date && <CvField section="certifications" entry={crt.id} field="date" className="r-dates">{crt.date}</CvField>}
                </motion.div>
              ))}
            </div>
          </motion.section>
        ) : null;
      case "skills":
        return hasAside ? null : <div key="skills">{Skills}</div>;
      default:
        return null;
    }
  };

  const header = (
    <motion.header data-cv-section="contact" variants={item} layout className="r-header">
      <EditableText
        as="h1"
        className="r-name"
        value={basics.fullName}
        placeholder="Your Name"
        onCommit={(v) => setBasics({ fullName: v })}
      />
      {(basics.title || previewEdit) && (
        <EditableText
          as="p"
          className="r-title"
          value={basics.title}
          placeholder="Your professional title"
          onCommit={(v) => setBasics({ title: v })}
        />
      )}
      <div className="r-contact">
        {(["location", "email", "phone"] as const).filter((f) => basics[f]).map((f) => (
          <CvField key={f} section="contact" field={f}>{basics[f]}</CvField>
        ))}
        {basics.links.filter((l) => l.url).map((l) => (
          <CvField key={l.id} section="contact" entry={l.id} field="url" href={normalizedHref(l.url)} className="r-link">
            {l.label || l.url}
          </CvField>
        ))}
      </div>
    </motion.header>
  );

  const main = <div className="r-main">{cv.order.map(section)}</div>;
  const showAside = hasAside && Boolean(Skills);
  const aside = showAside ? <aside className="r-aside">{Skills}</aside> : null;

  return (
    <motion.article
      variants={container}
      initial="hidden"
      animate="show"
      className={`resume ${root} lay-${layout}`}
      aria-label="CV preview"
    >
      {header}
      {showAside ? (
        // DOM order is always main-then-aside — a linear reader (ATS text
        // extraction, Ctrl-F, a screen reader) meets Summary/Experience/
        // Education before the Skills sidebar regardless of which side it's
        // drawn on. Visual left/right placement is CSS-only (`order` in
        // resume.css, keyed off `.lay-aside-left`/`.lay-aside-right`).
        <div className="r-grid">
          {main}
          {aside}
        </div>
      ) : (
        main
      )}
    </motion.article>
  );
}
