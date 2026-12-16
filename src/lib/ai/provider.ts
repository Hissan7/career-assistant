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
import { DEFAULT_OPENAI_MODEL, OpenAIProvider } from "@/lib/ai/openai";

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
  /** The CV as lines with ids (no header), so evidence can name its line. */
  sections: CvSection[];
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
  /** The user's constraints and goals, so live suggestions can fit them. */
  preferences: { hoursPerWeek: number; budget: string; examConstraints: boolean; goals: string };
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
  /** Earlier questions' text, so a live model doesn't repeat them. */
  previousQuestions: string[];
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
  /** What the user has already done in Steps 4 and 5. */
  done: { skillPlan: boolean; coverLetter: boolean; interviewAnswers: number };
  /** The confirmed CV without its header (name and contact details), or null before Step 1. */
  cv: string | null;
  /** The user's Step 1 answers. */
  answers: { goals: string; careerGap: string; hoursPerWeek: number; budget: string; examConstraints: boolean };
}
export interface ChatInput {
  message: string;
  history: { role: "user" | "assistant"; content: string }[];
  context: ChatContext;
}

export interface AIProvider {
  readonly mode: Mode;
  readonly name: string;
  /** Requirements in a job advert. Ids are set by the provider and must be unique. */
  extractRequirements(input: { jobAdvert: string }): Promise<Requirement[]>;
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
  return select("AI_PROVIDER", env);
}

function select(variable: "AI_PROVIDER" | "CHAT_PROVIDER", env: Record<string, string | undefined>): AIProvider {
  const selected = (env[variable] ?? "mock").trim().toLowerCase();
  if (selected === "mock") return new MockAIProvider();
  if (selected === "openai") {
    if (!env.OPENAI_API_KEY?.trim()) throw new ProviderConfigError(`${variable}=openai but OPENAI_API_KEY is not set.`);
    return new OpenAIProvider(env.OPENAI_API_KEY.trim(), env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL);
  }
  throw new ProviderConfigError(`Unknown ${variable} "${selected}". Supported: mock, openai.`);
}

export type ChatProvider = Pick<AIProvider, "mode" | "name" | "chat">;

/** The chat can use a live model (CHAT_PROVIDER=openai) independently of the stages (AI_PROVIDER). */
export function getChatProvider(env: Record<string, string | undefined> = process.env): ChatProvider {
  return select("CHAT_PROVIDER", env);
}
