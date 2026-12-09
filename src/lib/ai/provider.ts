import type {
  ChatReply,
  CompanyInsights,
  CoverLetter,
  Coverage,
  CvAnalysis,
  CvSection,
  GroundingResult,
  InterviewFeedback,
  InterviewQuestion,
  Mode,
  Requirement,
  SkillGap,
  SuggestionDraft,
} from "@/lib/ai/schemas";
import { MockAIProvider } from "@/lib/ai/mock";

// Provider-independent contract. Workflows depend only on this interface, never on an SDK.
// Every result is treated as untrusted and validated with the Zod schemas by the caller.

export interface ReviewInput {
  sections: CvSection[];
  requirements: Requirement[];
  coverage: Coverage[];
  cvText: string;
}
export interface GroundingInput {
  suggestion: SuggestionDraft;
  cvText: string;
}
/** Company research never receives the CV: company and role are enough. */
export interface CompanyInput {
  company: string;
  role: string;
  applicationType: string;
}
export interface GapInput {
  requirements: Requirement[];
  coverage: Coverage[];
}
export interface PackInput {
  company: string;
  role: string;
  applicationType: string;
  requirements: Requirement[];
  coverage: Coverage[];
  /** CV sections with only user-approved edits applied. */
  approvedSections: CvSection[];
}
export interface InterviewInput {
  company: string;
  role: string;
  requirements: Requirement[];
  coverage: Coverage[];
  previousQuestionIds: string[];
}
export interface InterviewAnswerInput {
  question: InterviewQuestion;
  answer: string;
}
export interface ChatContext {
  company: string;
  role: string;
  stage: number;
  hasInputs: boolean;
  counts: { pending: number; accepted: number; rejected: number };
  suggestions: { id: string; reason: string; requirementIds: string[]; status: string }[];
  requirements: (Requirement & { status: string })[];
  research: { stages: string[]; sourceTypes: string[]; isGeneric: boolean } | null;
}
export interface ChatInput {
  message: string;
  history: { role: "user" | "assistant"; content: string }[];
  context: ChatContext;
}

export interface AIProvider {
  readonly mode: Mode;
  readonly name: string;
  analyseCV(input: ReviewInput): Promise<CvAnalysis>;
  checkGrounding(input: GroundingInput): Promise<GroundingResult>;
  researchCompany(input: CompanyInput): Promise<CompanyInsights>;
  analyseSkillGaps(input: GapInput): Promise<SkillGap[]>;
  generateCoverLetter(input: PackInput): Promise<CoverLetter>;
  generateInterviewQuestion(input: InterviewInput): Promise<InterviewQuestion>;
  provideInterviewFeedback(input: InterviewAnswerInput): Promise<InterviewFeedback>;
  chat(input: ChatInput): Promise<ChatReply>;
}

export class ProviderConfigError extends Error {}

/**
 * Select the provider from AI_PROVIDER. A selected but unavailable live provider
 * fails explicitly; it never silently falls back to mock output.
 */
export function getProvider(env: Record<string, string | undefined> = process.env): AIProvider {
  const selected = (env.AI_PROVIDER ?? "mock").trim().toLowerCase();
  if (selected === "mock") return new MockAIProvider();
  if (selected === "openai") {
    if (!env.OPENAI_API_KEY) throw new ProviderConfigError("AI_PROVIDER=openai but OPENAI_API_KEY is not set.");
    // Phase D (pending lecturer approval): implement an OpenAIProvider with structured outputs here.
    throw new ProviderConfigError("The live OpenAI provider is not implemented yet (pending approval). Set AI_PROVIDER=mock.");
  }
  throw new ProviderConfigError(`Unknown AI_PROVIDER "${selected}". Supported now: mock.`);
}
