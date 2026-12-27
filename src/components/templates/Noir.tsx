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

/** Noir — dark, luxe, gold-accented single column with oversized serif. */
export function Noir({ cv }: { cv: CVData }) {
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

  const section = (key: SectionKey) => {
    switch (key) {
      case "summary":
        return basics.summary || previewEdit ? (
          <motion.section key="summary" data-cv-section="summary" variants={item} layout className="nr-block">
            <h2 className="nr-h2">Profile</h2>
            <EditableText
              as="p"
              className="nr-summary"
              value={basics.summary}
              placeholder="Write a short professional summary…"
              multiline
              onCommit={(v) => setBasics({ summary: v })}
            />
          </motion.section>
        ) : null;
      case "experience":
        return cv.experience.length ? (
          <motion.section key="experience" data-cv-section="experience" variants={item} layout className="nr-block">
            <h2 className="nr-h2">Experience</h2>
            {cv.experience.map((exp) => (
              <motion.div key={exp.id} data-cv-entry={exp.id} variants={item} layout className="nr-role">
                <div className="nr-role-head">
                  <EditableText
                    as="p"
                    className="nr-role-title"
                    value={exp.role}
                    placeholder="Role"
                    onCommit={(v) => updateExperience(exp.id, { role: v })}
                  />
                  <CvField section="experience" entry={exp.id} field="startDate" className="nr-dates">{dateRange(exp.startDate, exp.endDate, exp.current)}</CvField>
                </div>
                <p className="nr-co">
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
                    <ul className="nr-bullets">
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
          <motion.section key="education" data-cv-section="education" variants={item} layout className="nr-block">
            <h2 className="nr-h2">Education</h2>
            {cv.education.map((ed) => (
              <motion.div key={ed.id} data-cv-entry={ed.id} variants={item} layout className="nr-role">
                <div className="nr-role-head">
                  <p className="nr-role-title">
                    <EditableText
                      as="span"
                      value={ed.degree}
                      placeholder="Degree"
                      onCommit={(v) => updateEducation(ed.id, { degree: v })}
                    />
                    {ed.field && <>{" · "}<CvField section="education" entry={ed.id} field="field">{ed.field}</CvField></>}
                  </p>
                  <CvField section="education" entry={ed.id} field="startDate" className="nr-dates">{dateRange(ed.startDate, ed.endDate)}</CvField>
                </div>
                <EditableText
                  as="p"
                  className="nr-co"
                  value={ed.institution}
                  placeholder="Institution"
                  onCommit={(v) => updateEducation(ed.id, { institution: v })}
                />
                {ed.details && <CvField section="education" entry={ed.id} field="details" as="p" className="nr-details">{ed.details}</CvField>}
              </motion.div>
            ))}
          </motion.section>
        ) : null;
      case "projects":
        return cv.projects.length ? (
          <motion.section key="projects" data-cv-section="projects" variants={item} layout className="nr-block">
            <h2 className="nr-h2">Projects</h2>
            {cv.projects.map((prj) => (
              <motion.div key={prj.id} data-cv-entry={prj.id} variants={item} layout className="nr-role">
                <div className="nr-role-head">
                  <EditableText
                    as="p"
                    className="nr-role-title"
                    value={prj.name}
                    placeholder="Project"
                    onCommit={(v) => updateProject(prj.id, { name: v })}
                  />
                  <CvField section="projects" entry={prj.id} field="startDate" className="nr-dates">{dateRange(prj.startDate, prj.endDate)}</CvField>
                </div>
                {(prj.role || prj.url) && (
                  <p className="nr-co">
                    {prj.role && <CvField section="projects" entry={prj.id} field="role">{prj.role}</CvField>}
                    {prj.role && prj.url ? " · " : ""}
                    {prj.url && (
                      <CvField section="projects" entry={prj.id} field="url" href={normalizedHref(prj.url)} className="nr-link">{prj.url}</CvField>
                    )}
                  </p>
                )}
                {(prj.highlights.filter(Boolean).length > 0 || previewEdit) && (
                  <>
                    <ul className="nr-bullets">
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
          <motion.section key="certifications" data-cv-section="certifications" variants={item} layout className="nr-block">
            <h2 className="nr-h2">Certifications</h2>
            {cv.certifications.map((crt) => (
              <motion.div key={crt.id} data-cv-entry={crt.id} variants={item} layout className="nr-role">
                <div className="nr-role-head">
                  <p className="nr-role-title">
                    {crt.url ? (
                      <CvField section="certifications" entry={crt.id} field="name" href={normalizedHref(crt.url)} className="nr-link">{crt.name || "Certification"}</CvField>
                    ) : (
                      <EditableText
                        as="span"
                        value={crt.name}
                        placeholder="Certification"
                        onCommit={(v) => updateCertification(crt.id, { name: v })}
                      />
                    )}
                  </p>
                  {crt.date && <CvField section="certifications" entry={crt.id} field="date" className="nr-dates">{crt.date}</CvField>}
                </div>
                {(crt.issuer || previewEdit) && (
                  <EditableText
                    as="p"
                    className="nr-co"
                    value={crt.issuer ?? ""}
                    placeholder="Issuer"
                    onCommit={(v) => updateCertification(crt.id, { issuer: v })}
                  />
                )}
              </motion.div>
            ))}
          </motion.section>
        ) : null;
      case "skills":
        return cv.skills.length ? (
          <motion.section key="skills" data-cv-section="skills" variants={item} layout className="nr-block">
            <h2 className="nr-h2">Skills</h2>
            <div className="nr-skills">
              {cv.skills.map((g) => (
                <div key={g.id} data-cv-entry={g.id} className="nr-skillrow">
                  <EditableText
                    as="span"
                    className="nr-skillcat"
                    value={g.category}
                    placeholder="Category"
                    onCommit={(v) => updateSkillGroup(g.id, { category: v })}
                  />
                  <CvField section="skills" entry={g.id} field="newSkill" className="nr-skillitems">{g.items.join(" · ")}</CvField>
                </div>
              ))}
            </div>
          </motion.section>
        ) : null;
      default:
        return null;
    }
  };

  return (
    <motion.article variants={container} initial="hidden" animate="show" className="noir" aria-label="CV preview">
      <motion.header data-cv-section="contact" variants={item} layout className="nr-header">
        <span className="nr-kicker">Curriculum Vitae</span>
        <EditableText
          as="h1"
          className="nr-name"
          value={basics.fullName}
          placeholder="Your Name"
          onCommit={(v) => setBasics({ fullName: v })}
        />
        {(basics.title || previewEdit) && (
          <EditableText
            as="p"
            className="nr-title"
            value={basics.title}
            placeholder="Your professional title"
            onCommit={(v) => setBasics({ title: v })}
          />
        )}
        <div className="nr-contact">
          {(["location", "email", "phone"] as const).filter((f) => basics[f]).map((f) => (
            <CvField key={f} section="contact" field={f}>{basics[f]}</CvField>
          ))}
          {basics.links.filter((l) => l.url).map((l) => (
            <CvField key={l.id} section="contact" entry={l.id} field="url" href={normalizedHref(l.url)} className="nr-link">
              {l.label || l.url}
            </CvField>
          ))}
        </div>
      </motion.header>
      <div className="nr-body">{cv.order.map(section)}</div>
    </motion.article>
  );
}
