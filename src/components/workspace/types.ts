import type { Dispatch, SetStateAction } from "react";
import type { WorkspaceState } from "@/lib/workflows/applications";

export type State = WorkspaceState;

export interface StepProps {
  state: State;
  setState: Dispatch<SetStateAction<State>>;
  goTo: (stage: number) => void;
  /** The assistant chat sends messages to OpenAI. */
  chatLive: boolean;
  /** The five steps use OpenAI instead of the mock provider. */
  aiLive: boolean;
}

export const STAGE_NAMES = ["Get your details in", "Improve the CV together", "How this company hires", "Fill the gaps in your CV", "Ready to apply"];

export const IMPORTANCE_LABEL: Record<string, string> = { required: "Essential", preferred: "Desirable", unknown: "Importance not stated" };
export const COVERAGE_LABEL: Record<string, { text: string; tone: "green" | "amber" | "slate" }> = {
  evidenced: { text: "Evidenced in CV", tone: "green" },
  partial: { text: "Partly evidenced", tone: "amber" },
  not_evidenced: { text: "Not evidenced in CV", tone: "slate" },
};
