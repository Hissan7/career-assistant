import type { CostCategory, Recommendation } from "@/lib/ai/schemas";

// Pure constraint filtering, shared by the server and the Step 4 UI.

export interface Preferences {
  budget: "free" | "low" | "any";
  hoursPerWeek: number;
  examConstraints: boolean;
}

export const MAX_WEEKS = 12;
const COST_RANK: Record<CostCategory, number> = { free: 0, low: 1, paid: 2 };
const BUDGET_RANK: Record<Preferences["budget"], number> = { free: 0, low: 1, any: 2 };

export interface RatedRecommendation extends Recommendation {
  weeks: number | null;
  feasible: boolean;
  why: string[];
}

export function rateRecommendation(rec: Recommendation, prefs: Preferences): RatedRecommendation {
  const why: string[] = [];
  const weeks = prefs.hoursPerWeek > 0 ? Math.ceil(rec.estimatedHours / prefs.hoursPerWeek) : null;
  if (COST_RANK[rec.costCategory] > BUDGET_RANK[prefs.budget]) why.push("over your budget");
  if (prefs.examConstraints && !rec.selfPaced) why.push("fixed schedule may clash with exams");
  if (weeks === null) why.push("no weekly hours available");
  else if (weeks > MAX_WEEKS) why.push(`about ${weeks} weeks at ${prefs.hoursPerWeek} h/week`);
  return { ...rec, weeks, feasible: why.length === 0, why };
}
