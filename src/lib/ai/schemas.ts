import { z } from "zod";

// Domain contracts shared by every AI provider. Model output is untrusted: every
// provider result is parsed through these schemas before it is used or saved.

const shortText = z.string().trim().min(1).max(1000);
const id = z.string().trim().min(1).max(80);

export const modeSchema = z.enum(["mock", "live"]);
export type Mode = z.infer<typeof modeSchema>;

export const generationMetaSchema = z.object({
  mode: modeSchema,
  provider: z.string().min(1).max(40),
  generatedAt: z.string(),
});
export type GenerationMeta = z.infer<typeof generationMetaSchema>;

// ---- CV structure and requirements (deterministic, server-owned) ----

export const cvBlockSchema = z.object({
  id,
  text: z.string().max(5000),
  bullet: z.boolean(),
});
export const cvSectionSchema = z.object({
  id,
  title: z.string().max(200),
  blocks: z.array(cvBlockSchema),
});
export type CvBlock = z.infer<typeof cvBlockSchema>;
export type CvSection = z.infer<typeof cvSectionSchema>;

export const importanceSchema = z.enum(["required", "preferred", "unknown"]);
export const requirementSchema = z.object({
  id,
  text: shortText,
  importance: importanceSchema,
  keywords: z.array(z.string()).max(10),
});
export type Requirement = z.infer<typeof requirementSchema>;

export const evidenceSchema = z.object({ blockId: id, quote: z.string().min(1).max(5000) });
export type Evidence = z.infer<typeof evidenceSchema>;

export const coverageStatusSchema = z.enum(["evidenced", "partial", "not_evidenced"]);
export type CoverageStatus = z.infer<typeof coverageStatusSchema>;

export const coverageSchema = z.object({
  requirementId: id,
  status: coverageStatusSchema,
  evidence: z.array(evidenceSchema),
  missingKeywords: z.array(z.string()),
});
export type Coverage = z.infer<typeof coverageSchema>;

// ---- CV analysis ----

export const suggestionDraftSchema = z.object({
  blockId: id,
  requirementIds: z.array(id).max(10),
  originalText: z.string().min(1).max(5000),
  suggestedText: z.string().trim().min(1).max(5000),
  reason: shortText,
  evidence: z.array(evidenceSchema).min(1).max(5),
});
export type SuggestionDraft = z.infer<typeof suggestionDraftSchema>;

export const cvAnalysisSchema = z.object({
  suggestions: z.array(suggestionDraftSchema).max(30),
  coverage: z.array(coverageSchema),
  formattingAdvice: z.array(z.object({ id, message: shortText })),
});
export type CvAnalysis = z.infer<typeof cvAnalysisSchema>;

export const groundingVerdictSchema = z.enum(["supported", "unsupported", "uncertain"]);
export type GroundingVerdict = z.infer<typeof groundingVerdictSchema>;
export const groundingResultSchema = z.object({
  verdict: groundingVerdictSchema,
  reason: shortText,
  verifiedEvidence: z.array(evidenceSchema),
});
export type GroundingResult = z.infer<typeof groundingResultSchema>;

// ---- Company insights ----

export const sourceTypeSchema = z.enum(["official", "anecdotal", "unknown"]);
export const sourceSchema = z.object({
  id,
  title: shortText,
  url: z.string().url().nullable(),
  type: sourceTypeSchema,
  publishedAt: z.string().nullable(),
  accessedAt: z.string().nullable(),
  excerpt: shortText,
  mock: z.boolean(),
});
export type Source = z.infer<typeof sourceSchema>;

export const claimSchema = z.object({
  id,
  stageId: id,
  text: shortText,
  sourceIds: z.array(id).min(1),
  conflictsWith: z.array(id).default([]),
});
export type Claim = z.infer<typeof claimSchema>;

export const stageSchema = z.object({
  id,
  order: z.number().int().min(1),
  name: shortText,
  description: shortText,
  /** Generic preparation advice — not a factual claim about the company. */
  tips: z.array(shortText),
});
export type Stage = z.infer<typeof stageSchema>;

export const companyInsightsSchema = z.object({
  isGeneric: z.boolean(),
  uncertainty: shortText,
  deadline: z.string().nullable(),
  stages: z.array(stageSchema),
  claims: z.array(claimSchema),
  sources: z.array(sourceSchema),
});
export type CompanyInsights = z.infer<typeof companyInsightsSchema>;

// ---- Skill gaps ----

export const costCategorySchema = z.enum(["free", "low", "paid"]);
export type CostCategory = z.infer<typeof costCategorySchema>;
export const recommendationSchema = z.object({
  id,
  title: shortText,
  type: z.enum(["course", "project", "tutorial", "certificate"]),
  estimatedHours: z.number().int().min(1).max(500),
  costCategory: costCategorySchema,
  selfPaced: z.boolean(),
  reason: shortText,
  url: z.string().url().nullable(),
});
export type Recommendation = z.infer<typeof recommendationSchema>;

export const skillGapSchema = z.object({
  requirementId: id,
  status: coverageStatusSchema,
  evidence: z.array(evidenceSchema),
  recommendations: z.array(recommendationSchema),
});
export type SkillGap = z.infer<typeof skillGapSchema>;

// ---- Application pack ----

export const coverLetterSchema = z.object({
  text: z.string().min(1).max(10000),
  evidenceNotes: z.array(z.object({ requirementId: id, blockId: id })),
  warnings: z.array(shortText),
});
export type CoverLetter = z.infer<typeof coverLetterSchema>;

export const interviewQuestionSchema = z.object({
  questionId: id,
  question: shortText,
  competency: z.string().min(1).max(100),
});
export type InterviewQuestion = z.infer<typeof interviewQuestionSchema>;

export const starElementSchema = z.object({
  element: z.enum(["situation", "task", "action", "result"]),
  present: z.boolean(),
  comment: shortText,
});
export const interviewFeedbackSchema = z.object({
  star: z.array(starElementSchema).length(4),
  strengths: z.array(shortText),
  missingElements: z.array(z.string()),
  advice: z.array(shortText),
  limitations: shortText,
});
export type InterviewFeedback = z.infer<typeof interviewFeedbackSchema>;

// ---- Chat ----

export const chatReplySchema = z.object({
  reply: z.string().min(1).max(4000),
  references: z.array(z.object({ kind: z.enum(["suggestion", "source", "requirement", "stage"]), id })),
  limitations: z.string().max(500).nullable(),
});
export type ChatReply = z.infer<typeof chatReplySchema>;
