import type { CompanyInsights, SkillGap } from "@/lib/ai/schemas";

// Preparation checklist derived from current state on every read, so it never drifts
// from the hiring overview or skill plan. Only the ticked item IDs are stored.

export interface ChecklistItem {
  id: string;
  text: string;
  source: "stage" | "skill" | "goal" | "general";
  done: boolean;
}

export function buildChecklist(input: {
  insights: CompanyInsights | null;
  gaps: SkillGap[];
  selectedIds: string[];
  goals: string;
  deadline: Date | null;
  checkedIds: string[];
}): ChecklistItem[] {
  const items: Omit<ChecklistItem, "done">[] = [
    { id: "review-cv", text: "Review every CV suggestion and download your approved CV", source: "general" },
    { id: "cover-letter", text: "Personalise and proofread your cover letter", source: "general" },
    {
      id: "deadline",
      text: input.deadline
        ? `Submit before your deadline: ${input.deadline.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}`
        : "Deadline unknown — check the advert or employer's site",
      source: "general",
    },
  ];
  if (input.insights) {
    // The offer and onboarding come after applying, so there is nothing to prepare for them here.
    for (const stage of input.insights.stages.filter((s) => !/\b(offer|onboard)/i.test(s.name)))
      items.push({ id: `stage-${stage.id}`, text: `Prepare for: ${stage.name}${input.insights.isGeneric ? " (generic stage; actual process unknown)" : ""}`, source: "stage" });
  } else {
    items.push({ id: "stages-unknown", text: "Hiring stages unknown — view Step 3 or the employer's official careers page", source: "stage" });
  }
  for (const gap of input.gaps)
    for (const rec of gap.recommendations)
      if (input.selectedIds.includes(rec.id)) items.push({ id: `skill-${rec.id}`, text: `Start: ${rec.title}`, source: "skill" });
  if (input.goals.trim()) items.push({ id: "goal", text: `Keep your goal in mind: ${input.goals.trim()}`, source: "goal" });
  items.push({ id: "interview-practice", text: "Practise at least one interview answer using STAR", source: "general" });
  return items.map((i) => ({ ...i, done: input.checkedIds.includes(i.id) }));
}
