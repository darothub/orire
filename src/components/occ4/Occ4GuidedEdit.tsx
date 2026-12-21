"use client";
import { Button } from "@/components/ui/Button";
import type { GuidedChoice, GuidedEdit, MultiEditPlan } from "@/lib/v4/guidedCvEdit";

export function Occ4GuidedEdit({ guided, multiPlan, disabled, onChoose, onGenerate, onCancel }: {
  guided: GuidedEdit | null;
  multiPlan: MultiEditPlan | null;
  disabled: boolean;
  onChoose: (state: GuidedEdit, choice: GuidedChoice, evidence?: string, record?: boolean) => void;
  onGenerate: (plan: MultiEditPlan) => Promise<void>;
  onCancel: () => void;
}) {
  if (guided) return (
    <section className="occ4-context" aria-label={guided.phase === "choose" ? "Choose edit target" : "Provide achievement facts"}>
      <b>{guided.phase === "choose" ? guided.question : "Confirm achievement facts for " + guided.choice.label}</b>
      {guided.phase === "choose" ? <div className="occ4-chiprow" style={{ maxHeight: "min(45vh, 360px)", overflowY: "auto" }}>
        {guided.choices.map((choice, index) => <button key={index} type="button" className="occ4-chip" style={{ whiteSpace: "normal", textAlign: "left", overflowWrap: "anywhere", maxWidth: "100%" }} disabled={disabled}
          onClick={() => onChoose(guided, choice, guided.evidence, true)}>{index + 1}. {choice.label}</button>)}
      </div> : <small>Reply with the facts in your own words. Only the selected entry can receive the proposed bullet.</small>}
      <div className="occ4-context-actions"><Button variant="ghost" size="sm" onClick={onCancel}>Cancel request</Button></div>
    </section>
  );
  if (multiPlan) return (
    <section className="occ4-context" aria-label="Prepare edit list">
      <b>Prepare {multiPlan.steps.length} edits</b>
      <small>Uses {multiPlan.paid} monthly {multiPlan.paid === 1 ? "refine" : "refines"}. Nothing is saved until you approve.</small>
      <div className="occ4-context-actions">
        <Button variant="ghost" size="sm" onClick={onCancel}>Cancel request</Button>
        <Button variant="primary" size="sm" disabled={disabled} onClick={() => void onGenerate(multiPlan)}>Generate suggestions</Button>
      </div>
    </section>
  );
  return null;
}
