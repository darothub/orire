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

/** Vertex — bold full-height gradient sidebar with crisp white main column. */
export function Vertex({ cv }: { cv: CVData }) {
  const { basics } = cv;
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
  const initials = (basics.fullName || "Y N")
    .split(" ")
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const section = (key: SectionKey) => {
    switch (key) {
      case "summary":
        return basics.summary || previewEdit ? (
          <motion.section key="summary" data-cv-section="summary" variants={item} layout className="vx-block">
            <h2 className="vx-h2">Profile</h2>
            <EditableText
              as="p"
              className="vx-summary"
              value={basics.summary}
              placeholder="Write a short professional summary…"
              multiline
              onCommit={(v) => setBasics({ summary: v })}
            />
          </motion.section>
        ) : null;
      case "experience":
        return cv.experience.length ? (
          <motion.section key="experience" data-cv-section="experience" variants={item} layout className="vx-block">
            <h2 className="vx-h2">Experience</h2>
            {cv.experience.map((exp) => (
              <motion.div key={exp.id} data-cv-entry={exp.id} variants={item} layout className="vx-role">
                <span className="vx-node" />
                <div className="vx-role-head">
                  <EditableText
                    as="p"
                    className="vx-role-title"
                    value={exp.role}
                    placeholder="Role"
                    onCommit={(v) => updateExperience(exp.id, { role: v })}
                  />
                  <CvField section="experience" entry={exp.id} field="startDate" className="vx-dates">{dateRange(exp.startDate, exp.endDate, exp.current)}</CvField>
                </div>
                <p className="vx-co">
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
                    <ul className="vx-bullets">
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
          </motion.section>
        ) : null;
      case "education":
        return cv.education.length ? (
          <motion.section key="education" data-cv-section="education" variants={item} layout className="vx-block">
            <h2 className="vx-h2">Education</h2>
            {cv.education.map((ed) => (
              <motion.div key={ed.id} data-cv-entry={ed.id} variants={item} layout className="vx-role">
                <span className="vx-node" />
                <div className="vx-role-head">
                  <p className="vx-role-title">
                    <EditableText
                      as="span"
                      value={ed.degree}
                      placeholder="Degree"
                      onCommit={(v) => updateEducation(ed.id, { degree: v })}
                    />
                    {ed.field && <>{" · "}<CvField section="education" entry={ed.id} field="field">{ed.field}</CvField></>}
                  </p>
                  <CvField section="education" entry={ed.id} field="startDate" className="vx-dates">{dateRange(ed.startDate, ed.endDate)}</CvField>
                </div>
                <EditableText
                  as="p"
                  className="vx-co"
                  value={ed.institution}
                  placeholder="Institution"
                  onCommit={(v) => updateEducation(ed.id, { institution: v })}
                />
                {ed.details && <CvField section="education" entry={ed.id} field="details" as="p" className="vx-details">{ed.details}</CvField>}
              </motion.div>
            ))}
          </motion.section>
        ) : null;
      case "projects":
        return cv.projects.length ? (
          <motion.section key="projects" data-cv-section="projects" variants={item} layout className="vx-block">
            <h2 className="vx-h2">Projects</h2>
            {cv.projects.map((prj) => (
              <motion.div key={prj.id} data-cv-entry={prj.id} variants={item} layout className="vx-role">
                <span className="vx-node" />
                <div className="vx-role-head">
                  <EditableText
                    as="p"
                    className="vx-role-title"
                    value={prj.name}
                    placeholder="Project"
                    onCommit={(v) => updateProject(prj.id, { name: v })}
                  />
                  <CvField section="projects" entry={prj.id} field="startDate" className="vx-dates">{dateRange(prj.startDate, prj.endDate)}</CvField>
                </div>
                {(prj.role || prj.url) && (
                  <p className="vx-co">
                    {prj.role && <CvField section="projects" entry={prj.id} field="role">{prj.role}</CvField>}
                    {prj.role && prj.url ? " · " : ""}
                    {prj.url && (
                      <CvField section="projects" entry={prj.id} field="url" href={normalizedHref(prj.url)} className="vx-link">{prj.url}</CvField>
                    )}
                  </p>
                )}
                {(prj.highlights.filter(Boolean).length > 0 || previewEdit) && (
                  <>
                    <ul className="vx-bullets">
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
          </motion.section>
        ) : null;
      case "certifications":
        return cv.certifications.length ? (
          <motion.section key="certifications" data-cv-section="certifications" variants={item} layout className="vx-block">
            <h2 className="vx-h2">Certifications</h2>
            {cv.certifications.map((crt) => (
              <motion.div key={crt.id} data-cv-entry={crt.id} variants={item} layout className="vx-role">
                <span className="vx-node" />
                <div className="vx-role-head">
                  <p className="vx-role-title">
                    {crt.url ? (
                      <CvField section="certifications" entry={crt.id} field="name" href={normalizedHref(crt.url)} className="vx-link">{crt.name || "Certification"}</CvField>
                    ) : (
                      <EditableText
                        as="span"
                        value={crt.name}
                        placeholder="Certification"
                        onCommit={(v) => updateCertification(crt.id, { name: v })}
                      />
                    )}
                  </p>
                  {crt.date && <CvField section="certifications" entry={crt.id} field="date" className="vx-dates">{crt.date}</CvField>}
                </div>
                {(crt.issuer || previewEdit) && (
                  <EditableText
                    as="p"
                    className="vx-co"
                    value={crt.issuer ?? ""}
                    placeholder="Issuer"
                    onCommit={(v) => updateCertification(crt.id, { issuer: v })}
                  />
                )}
              </motion.div>
            ))}
          </motion.section>
        ) : null;
      default:
        return null;
    }
  };

  const hasSkills = cv.skills.length > 0 && cv.order.includes("skills");

  // The DOM order here is deliberately Identity -> Main -> Skills — a linear
  // reader (ATS text extraction, Ctrl-F, a screen reader) meets name/contact,
  // then the substantive Experience/Education content, then Skills last,
  // instead of Skills before Experience just because it's visually a sidebar.
  // CSS grid placement (templates.css) re-pins both sidebar pieces to column 1
  // so the visual full-height gradient rail is unchanged.
  return (
    <motion.article variants={container} initial="hidden" animate="show" className="vertex" aria-label="CV preview">
      <aside data-cv-section="contact" className={`vx-side vx-side-top${hasSkills ? "" : " vx-side-full"}`}>
        <motion.div variants={item} className="vx-avatar">{initials}</motion.div>
        <EditableText
          as="h1"
          className="vx-name"
          value={basics.fullName}
          placeholder="Your Name"
          onCommit={(v) => setBasics({ fullName: v })}
        />
        {(basics.title || previewEdit) && (
          <EditableText
            as="p"
            className="vx-title"
            value={basics.title}
            placeholder="Your professional title"
            onCommit={(v) => setBasics({ title: v })}
          />
        )}

        <motion.div variants={item} className="vx-side-block">
          <h3 className="vx-side-h">Contact</h3>
          <div className="vx-contact">
            {(["location", "email", "phone"] as const).filter((f) => basics[f]).map((f) => (
              <CvField key={f} section="contact" field={f}>{basics[f]}</CvField>
            ))}
            {basics.links.filter((l) => l.url).map((l) => (
              <CvField key={l.id} section="contact" entry={l.id} field="url" href={normalizedHref(l.url)} className="vx-link">
                {l.label || l.url}
              </CvField>
            ))}
          </div>
        </motion.div>
      </aside>

      <div className="vx-main">{cv.order.filter((k) => k !== "skills").map(section)}</div>

      {hasSkills && (
        <aside data-cv-section="skills" className="vx-side vx-side-bottom">
          <motion.div variants={item} className="vx-side-block">
            <h3 className="vx-side-h">Skills</h3>
            {cv.skills.map((g) => (
              <div key={g.id} data-cv-entry={g.id} className="vx-skillgroup">
                <EditableText
                  as="p"
                  className="vx-skillcat"
                  value={g.category}
                  placeholder="Category"
                  onCommit={(v) => updateSkillGroup(g.id, { category: v })}
                />
                <div className="vx-chips">
                  {g.items.map((s, i) => (
                    <CvField key={i} section="skills" entry={g.id} field="newSkill" className="vx-chip">{s}</CvField>
                  ))}
                </div>
              </div>
            ))}
          </motion.div>
        </aside>
      )}
    </motion.article>
  );
}
