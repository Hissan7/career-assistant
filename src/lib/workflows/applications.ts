import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { CompanyInsights, Coverage, CvSection, InterviewFeedback, Requirement, SkillGap } from "@/lib/ai/schemas";
import { prisma } from "@/lib/db";
import { approvedFingerprint } from "@/lib/documents/merge";
import { getProvider } from "@/lib/ai/provider";
import { notFound, rateLimit } from "@/lib/security/api";
import { buildChecklist } from "@/lib/workflows/checklist";

/** The provider for one user action. Live calls cost money, so each user gets a cap (per process, like the login limit). */
export function providerFor(userId: string) {
  const provider = getProvider();
  if (provider.mode === "live") rateLimit(`ai:${userId}`, 60, 60 * 60_000);
  return provider;
}

export const APPLICATION_TYPES = ["internship", "placement", "graduate-scheme", "part-time", "other"] as const;
export const STATUSES = ["draft", "applied", "test", "interview", "offer", "rejected"] as const;

export const detailsSchema = z.object({
  company: z.string().trim().max(120),
  role: z.string().trim().max(120),
  applicationType: z.enum(APPLICATION_TYPES),
  goals: z.string().trim().max(1000),
  careerGapNote: z.string().trim().max(1000),
  hoursPerWeek: z.number().int().min(0).max(60),
  budget: z.enum(["free", "low", "any"]),
  examConstraints: z.boolean(),
  deadline: z.iso.date().nullable(),
});
export type Details = z.infer<typeof detailsSchema>;

export const patchSchema = detailsSchema
  .partial()
  .extend({ currentStage: z.number().int().min(1).max(5).optional(), status: z.enum(STATUSES).optional() });

function toData(d: Partial<Details> & { currentStage?: number; status?: string }) {
  const { deadline, ...rest } = d;
  return { ...rest, ...(deadline !== undefined ? { deadline: deadline ? new Date(deadline) : null } : {}) };
}

/** Load an application only if it belongs to the user; otherwise a 404 that discloses nothing. */
export async function getOwned(userId: string, applicationId: string) {
  const app = await prisma.application.findFirst({ where: { id: applicationId, userId } });
  if (!app) throw notFound();
  return app;
}

export function listApplications(userId: string) {
  return prisma.application.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
    select: { id: true, company: true, role: true, applicationType: true, status: true, currentStage: true, isSample: true, updatedAt: true },
  });
}

export function createApplication(userId: string, details: Partial<Details> = {}) {
  return prisma.application.create({ data: { userId, company: "", role: "", applicationType: "other", ...toData(details) } });
}

export async function updateApplication(userId: string, applicationId: string, patch: z.infer<typeof patchSchema>) {
  await getOwned(userId, applicationId);
  return prisma.application.update({ where: { id: applicationId }, data: toData(patch) });
}

export async function deleteApplication(userId: string, applicationId: string) {
  // deleteMany scoped by userId: cascades remove revisions, suggestions, research, pack, chat and interview data.
  const { count } = await prisma.application.deleteMany({ where: { id: applicationId, userId } });
  if (!count) throw notFound();
}

const sample = (file: string) => readFileSync(path.join(process.cwd(), "sample-data", file), "utf8");

/** A synthetic application (fictional Jane Doe and Example Robotics Ltd). Inputs are prefilled but still need confirming. */
export const SAMPLE_DETAILS = {
  company: "Example Robotics Ltd",
  role: "Graduate Robotics Engineer",
  applicationType: "graduate-scheme",
  goals: "Move into robotics software after my AI degree.",
  hoursPerWeek: 5,
  budget: "free",
  examConstraints: true,
} as const;

export async function createSampleApplication(userId: string) {
  return prisma.application.create({ data: { userId, ...SAMPLE_DETAILS, isSample: true } });
}

export function sampleInputs() {
  return { cvText: sample("jane-doe-cv.txt"), jobAdvert: sample("example-robotics-advert.txt"), details: SAMPLE_DETAILS };
}

export interface RevisionAnalysis {
  coverage: Coverage[];
  formattingAdvice: { id: string; message: string }[];
  withheld: { blockId: string; reason: string }[];
  mode: string;
  provider: string;
  generatedAt: string;
}

/** Everything the five-stage workspace needs, scoped to the user. */
export async function getWorkspaceState(userId: string, applicationId: string) {
  const app = await getOwned(userId, applicationId);
  // Independent reads run together: each one is a round trip to the database.
  const [revision, research, chat, interviews] = await Promise.all([
    app.currentRevisionId
      ? prisma.inputRevision.findUnique({
          where: { id: app.currentRevisionId },
          include: { suggestions: { orderBy: { generatedAt: "asc" } }, skillAnalysis: true, pack: true },
        })
      : null,
    prisma.companyResearch.findUnique({ where: { applicationId } }),
    prisma.chatMessage.findMany({ where: { applicationId }, orderBy: { createdAt: "desc" }, take: 100 }).then((m) => m.reverse()),
    prisma.interviewAttempt.findMany({ where: { applicationId }, orderBy: { createdAt: "desc" }, take: 10 }),
  ]);

  const suggestions = revision?.suggestions ?? [];
  const insights = research ? (research.data as unknown as CompanyInsights) : null;
  const skills = revision?.skillAnalysis
    ? { gaps: revision.skillAnalysis.gaps as unknown as SkillGap[], selectedIds: revision.skillAnalysis.selectedIds as string[], mode: revision.skillAnalysis.mode, generatedAt: revision.skillAnalysis.generatedAt.toISOString() }
    : null;
  const requirements = (revision?.requirements ?? []) as Requirement[];
  const pack = revision?.pack;

  return {
    application: {
      id: app.id,
      company: app.company,
      role: app.role,
      applicationType: app.applicationType,
      goals: app.goals,
      careerGapNote: app.careerGapNote,
      hoursPerWeek: app.hoursPerWeek,
      budget: app.budget,
      examConstraints: app.examConstraints,
      deadline: app.deadline ? app.deadline.toISOString().slice(0, 10) : null,
      currentStage: app.currentStage,
      status: app.status,
      isSample: app.isSample,
    },
    revision: revision && {
      id: revision.id,
      number: revision.number,
      cvText: revision.cvText,
      jobAdvert: revision.jobAdvert,
      sections: revision.cvSections as CvSection[],
      requirements,
      analysis: revision.analysis as RevisionAnalysis | null,
    },
    suggestions: suggestions.map((s) => ({
      id: s.id,
      blockId: s.blockId,
      requirementIds: s.requirementIds as string[],
      originalText: s.originalText,
      suggestedText: s.suggestedText,
      reason: s.reason,
      evidence: s.evidence as { blockId: string; quote: string }[],
      groundingStatus: s.groundingStatus,
      groundingReason: s.groundingReason,
      status: s.status,
      editedDraft: s.editedDraft,
      approvedText: s.approvedText,
      mode: s.mode,
    })),
    research: research && {
      ...insights!,
      mode: research.mode,
      generatedAt: research.generatedAt.toISOString(),
      stale: research.company !== app.company || research.role !== app.role,
    },
    skills,
    pack: {
      coverLetter: pack?.coverLetter ?? "",
      meta: (pack?.coverLetterMeta ?? null) as { warnings: string[]; evidenceNotes: { requirementId: string; blockId: string }[]; mode: string; generatedAt: string } | null,
      stale: Boolean(pack?.snapshotFingerprint && pack.snapshotFingerprint !== approvedFingerprint(suggestions)),
      checklist: buildChecklist({
        insights,
        gaps: skills?.gaps ?? [],
        selectedIds: skills?.selectedIds ?? [],
        goals: app.goals,
        deadline: app.deadline,
        checkedIds: (pack?.checkedIds ?? []) as string[],
      }),
    },
    interviews: interviews.map((i) => ({ id: i.id, questionId: i.questionId, question: i.question, competency: i.competency, answer: i.answer, feedback: i.feedback as InterviewFeedback | null, mode: i.mode, createdAt: i.createdAt.toISOString() })),
    chat: chat.map((c) => ({ id: c.id, role: c.role, content: c.content, meta: c.meta as { references?: { kind: string; id: string }[]; limitations?: string | null } | null, mode: c.mode, createdAt: c.createdAt.toISOString() })),
  };
}

export type WorkspaceState = Awaited<ReturnType<typeof getWorkspaceState>>;
