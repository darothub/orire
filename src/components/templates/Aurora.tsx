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

/** Aurora — editorial light, luminous gradient spine, two-column rhythm. */
export function Aurora({ cv }: { cv: CVData }) {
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

  const renderSection = (key: SectionKey) => {
    switch (key) {
      case "summary":
        return basics.summary || previewEdit ? (
          <motion.section key="summary" data-cv-section="summary" variants={item} layout className="au-block">
            <h2 className="au-h2">Profile</h2>
            <EditableText
              as="p"
              className="au-summary"
              value={basics.summary}
              placeholder="Write a short professional summary…"
              multiline
              onCommit={(v) => setBasics({ summary: v })}
            />
          </motion.section>
        ) : null;
      case "experience":
        return cv.experience.length ? (
          <motion.section key="experience" data-cv-section="experience" variants={item} layout className="au-block">
            <h2 className="au-h2">Experience</h2>
            <div className="au-timeline">
              {cv.experience.map((exp) => (
                <motion.div key={exp.id} data-cv-entry={exp.id} variants={item} layout className="au-role">
                  <div className="au-role-head">
                    <div>
                      <EditableText
                        as="p"
                        className="au-role-title"
                        value={exp.role}
                        placeholder="Role"
                        onCommit={(v) => updateExperience(exp.id, { role: v })}
                      />
                      <p className="au-role-co">
                        <EditableText
                          as="span"
                          value={exp.company}
                          placeholder="Company"
                          onCommit={(v) => updateExperience(exp.id, { company: v })}
                        />
                        <ExperienceLocation exp={exp} />
                      </p>
                    </div>
                    <CvField section="experience" entry={exp.id} field="startDate" className="au-dates">{dateRange(exp.startDate, exp.endDate, exp.current)}</CvField>
                  </div>
                  {(exp.highlights.filter(Boolean).length > 0 || previewEdit) && (
                    <>
                      <ul className="au-bullets">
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
          <motion.section key="education" data-cv-section="education" variants={item} layout className="au-block">
            <h2 className="au-h2">Education</h2>
            {cv.education.map((ed) => (
              <motion.div key={ed.id} data-cv-entry={ed.id} variants={item} layout className="au-role">
                <div className="au-role-head">
                  <div>
                    <p className="au-role-title">
                      <EditableText
                        as="span"
                        value={ed.degree}
                        placeholder="Degree"
                        onCommit={(v) => updateEducation(ed.id, { degree: v })}
                      />
                      {ed.field && <>{" · "}<CvField section="education" entry={ed.id} field="field">{ed.field}</CvField></>}
                    </p>
                    <EditableText
                      as="p"
                      className="au-role-co"
                      value={ed.institution}
                      placeholder="Institution"
                      onCommit={(v) => updateEducation(ed.id, { institution: v })}
                    />
                  </div>
                  <CvField section="education" entry={ed.id} field="startDate" className="au-dates">{dateRange(ed.startDate, ed.endDate)}</CvField>
                </div>
                {ed.details && <CvField section="education" entry={ed.id} field="details" as="p" className="au-details">{ed.details}</CvField>}
              </motion.div>
            ))}
          </motion.section>
        ) : null;
      case "projects":
        return cv.projects.length ? (
          <motion.section key="projects" data-cv-section="projects" variants={item} layout className="au-block">
            <h2 className="au-h2">Projects</h2>
            <div className="au-timeline">
              {cv.projects.map((prj) => (
                <motion.div key={prj.id} data-cv-entry={prj.id} variants={item} layout className="au-role">
                  <div className="au-role-head">
                    <div>
                      <EditableText
                        as="p"
                        className="au-role-title"
                        value={prj.name}
                        placeholder="Project"
                        onCommit={(v) => updateProject(prj.id, { name: v })}
                      />
                      {(prj.role || prj.url) && (
                        <p className="au-role-co">
                          {prj.role && <CvField section="projects" entry={prj.id} field="role">{prj.role}</CvField>}
                          {prj.role && prj.url ? " · " : ""}
                          {prj.url && (
                            <CvField section="projects" entry={prj.id} field="url" href={normalizedHref(prj.url)} className="au-link">{prj.url}</CvField>
                          )}
                        </p>
                      )}
                    </div>
                    <CvField section="projects" entry={prj.id} field="startDate" className="au-dates">{dateRange(prj.startDate, prj.endDate)}</CvField>
                  </div>
                  {(prj.highlights.filter(Boolean).length > 0 || previewEdit) && (
                    <>
                      <ul className="au-bullets">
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
          <motion.section key="certifications" data-cv-section="certifications" variants={item} layout className="au-block">
            <h2 className="au-h2">Certifications</h2>
            {cv.certifications.map((crt) => (
              <motion.div key={crt.id} data-cv-entry={crt.id} variants={item} layout className="au-role">
                <div className="au-role-head">
                  <div>
                    <p className="au-role-title">
                      {crt.url ? (
                        <CvField section="certifications" entry={crt.id} field="name" href={normalizedHref(crt.url)} className="au-link">{crt.name || "Certification"}</CvField>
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
                        className="au-role-co"
                        value={crt.issuer ?? ""}
                        placeholder="Issuer"
                        onCommit={(v) => updateCertification(crt.id, { issuer: v })}
                      />
                    )}
                  </div>
                  {crt.date && <CvField section="certifications" entry={crt.id} field="date" className="au-dates">{crt.date}</CvField>}
                </div>
              </motion.div>
            ))}
          </motion.section>
        ) : null;
      default:
        return null;
    }
  };

  return (
    <motion.article variants={container} initial="hidden" animate="show" className="aurora" aria-label="CV preview">
      <motion.header data-cv-section="contact" variants={item} layout className="au-header">
        <EditableText
          as="h1"
          className="au-name"
          value={basics.fullName}
          placeholder="Your Name"
          onCommit={(v) => setBasics({ fullName: v })}
        />
        {(basics.title || previewEdit) && (
          <EditableText
            as="p"
            className="au-title"
            value={basics.title}
            placeholder="Your professional title"
            onCommit={(v) => setBasics({ title: v })}
          />
        )}
        <div className="au-contact">
          {(["location", "email", "phone"] as const).filter((f) => basics[f]).map((f) => (
            <CvField key={f} section="contact" field={f}>{basics[f]}</CvField>
          ))}
          {basics.links.filter((l) => l.url).map((l) => (
            <CvField key={l.id} section="contact" entry={l.id} field="url" href={normalizedHref(l.url)} className="au-link">
              {l.label || l.url}
            </CvField>
          ))}
        </div>
      </motion.header>

      <div className="au-grid">
        <div className="au-main">{cv.order.filter((k) => k !== "skills").map(renderSection)}</div>
        <aside className="au-side">
          {cv.skills.length > 0 && cv.order.includes("skills") && (
            <motion.section data-cv-section="skills" variants={item} layout className="au-block">
              <h2 className="au-h2">Skills</h2>
              {cv.skills.map((g) => (
                <motion.div key={g.id} data-cv-entry={g.id} variants={item} layout className="au-skillgroup">
                  <EditableText
                    as="p"
                    className="au-skillcat"
                    value={g.category}
                    placeholder="Category"
                    onCommit={(v) => updateSkillGroup(g.id, { category: v })}
                  />
                  <div className="au-chips">
                    {g.items.map((s, i) => (
                      <CvField key={i} section="skills" entry={g.id} field="newSkill" className="au-chip">{s}</CvField>
                    ))}
                  </div>
                </motion.div>
              ))}
            </motion.section>
          )}
        </aside>
      </div>
    </motion.article>
  );
}
