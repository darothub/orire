import { targetMatch } from "@/lib/ai/simulate";
import type { CVData } from "@/lib/cv/schema";
import { useCVStore } from "@/lib/store/cvStore";
import { useTargetStore } from "@/lib/store/targetStore";

/** Make a simulated ideal candidate the Studio benchmark, scored against the working CV as it is now. */
export function lockTarget(ideal: CVData, jd: string, label?: string) {
  const match = targetMatch(useCVStore.getState().cv, ideal, jd);
  useTargetStore.getState().setTarget(ideal, jd, match.score, label);
  useCVStore.getState().setSkillSuggestions(match.gap.missingSkills, ideal.skills);
}
