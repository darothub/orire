"use client";

import { useTargetStore } from "@/lib/store/targetStore";
import { WorkspaceJobControls } from "./WorkspaceJobControls";

export function StudioWorkspaceJob({ disabled = false, compact = false }: { disabled?: boolean; compact?: boolean }) {
  const description = useTargetStore(s => s.jd);
  const applicationId = useTargetStore(s => s.jobApplicationId);
  const binding = useTargetStore(s => s.workspaceJobRef);
  const setWorkspaceJob = useTargetStore(s => s.setWorkspaceJob);
  const setJobApplication = useTargetStore(s => s.setJobApplication);
  return <WorkspaceJobControls value={{ description, applicationId }} binding={binding} disabled={disabled} compact={compact}
    onApplication={setJobApplication} onLoad={setWorkspaceJob} onSaved={setWorkspaceJob} />;
}
