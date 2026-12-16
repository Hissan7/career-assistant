import { z } from "zod";
import { ACTION_REFUSAL, isActionRequest } from "@/lib/ai/guards";
import { getChatProvider, type ChatContext } from "@/lib/ai/provider";
import {
  chatReplySchema,
  companyInsightsSchema,
  coverLetterSchema,
  interviewFeedbackSchema,
  interviewQuestionSchema,
  skillGapSchema,
  type CvSection,
  type Requirement,
  type SkillGap,
} from "@/lib/ai/schemas";
import { prisma } from "@/lib/db";
import { approvedFingerprint } from "@/lib/documents/merge";
import { allBlocks, renderCvText } from "@/lib/documents/structure";
import { ApiError, LIMITS, notFound, rateLimit, withLock } from "@/lib/security/api";
import { safeHttpUrl } from "@/lib/security/url";
import { getOwned, providerFor, type RevisionAnalysis } from "@/lib/workflows/applications";
import { newFactCheck } from "@/lib/workflows/grounding";
import { skillsIn } from "@/lib/workflows/lexicon";
import { approvedCv, currentRevision } from "@/lib/workflows/review";

// Standard letter wording, so the fact check doesn't flag it as new details.
const LETTER_WORDS = "Dear Hiring Team I My Yours sincerely faithfully Thank you";

const CHECK = "Check before sending:";

/** The Step 2 claim check, run on a cover letter: details not in the approved CV, the advert or the Step 1 answers.
 * The letter is the user's own, so problems are warnings, never a block. */
function letterChecks(text: string, approvedText: string, jobAdvert: string, app: { company: string; role: string; goals: string; careerGapNote: string }): string[] {
  const prose = text.replace(/\[[^\]]*\]/g, "").replace(/Hiring Team/gi, "");
  const warnings: string[] = [];
  const check = newFactCheck(prose, [approvedText, jobAdvert, app.company, app.role, app.goals, app.careerGapNote, LETTER_WORDS].join("\n"));
  if (check.verdict === "unsupported") warnings.push(`${CHECK} ${check.reason.replace("found in the CV", "found in your CV, the advert or your Step 1 answers")}`);
  // Advert skills pass the check above, so skills the CV doesn't show get their own warning.
  const cvSkills = new Set(skillsIn(approvedText).map((k) => k.key));
  const unshown = skillsIn(prose).filter((k) => !cvSkills.has(k.key)).map((k) => k.label);
  if (unshown.length) warnings.unshift(`${CHECK} the letter mentions ${unshown.join(", ")}, which your CV doesn't show. Remove it, or make sure the letter doesn't claim it.`);
  return warnings;
}

// Stages 3–5 and chat. Each generation is an explicit user action, persisted with its
// mode, provider and timestamp. Provider output is validated before it is saved.

async function analysedRevision(userId: string, applicationId: string) {
  const app = await getOwned(userId, applicationId);
  const revision = app.currentRevisionId ? await prisma.inputRevision.findUnique({ where: { id: app.currentRevisionId } }) : null;
  const analysis = revision?.analysis as RevisionAnalysis | null | undefined;
  if (!revision || !analysis) throw new ApiError(409, "no_analysis", "Confirm your inputs and run the CV analysis in Step 1 first.");
  return { app, revision, analysis, requirements: revision.requirements as Requirement[] };
}

/** Only company and role are sent; never the CV. */
export async function generateResearch(userId: string, applicationId: string) {
  const app = await getOwned(userId, applicationId);
  if (!app.company || !app.role) throw new ApiError(409, "no_company", "Enter the company and role in Step 1 first.");
  return withLock(`research:${applicationId}`, async () => {
    const provider = providerFor(userId);
    const data = companyInsightsSchema.parse(await provider.researchCompany({ company: app.company, role: app.role, applicationType: app.applicationType }));
    // Defence in depth: only http(s) source URLs are kept.
    for (const s of data.sources) s.url = safeHttpUrl(s.url);
    const sourceIds = new Set(data.sources.map((s) => s.id));
    data.claims = data.claims.filter((c) => c.sourceIds.every((id) => sourceIds.has(id)));
    const fields = { company: app.company, role: app.role, data: data as object, mode: provider.mode, provider: provider.name, generatedAt: new Date() };
    await prisma.companyResearch.upsert({ where: { applicationId }, create: { applicationId, ...fields }, update: fields });
  });
}

export async function generateSkills(userId: string, applicationId: string) {
  const { app, revision, analysis, requirements } = await analysedRevision(userId, applicationId);
  return withLock(`skills:${revision.id}`, async () => {
    const provider = providerFor(userId);
    const preferences = { hoursPerWeek: app.hoursPerWeek, budget: app.budget, examConstraints: app.examConstraints, goals: app.goals };
    const gaps = z.array(skillGapSchema).parse(await provider.analyseSkillGaps({ requirements, coverage: analysis.coverage, preferences }));
    // One gap per requirement the CV doesn't fully evidence; status and evidence come from Step 1's checked coverage.
    const valid = analysis.coverage.flatMap((c) => {
      const g = gaps.find((x) => x.requirementId === c.requirementId);
      return g && c.status !== "evidenced" ? [{ ...g, status: c.status, evidence: c.evidence }] : [];
    });
    const fields = { gaps: valid as object[], mode: provider.mode, provider: provider.name, generatedAt: new Date() };
    await prisma.skillAnalysis.upsert({ where: { revisionId: revision.id }, create: { revisionId: revision.id, selectedIds: [], ...fields }, update: fields });
  });
}

export const skillsPatchSchema = z.object({
  revisionId: z.string(),
  selectedIds: z.array(z.string().max(120)).max(50).optional(),
  hoursPerWeek: z.number().int().min(0).max(60).optional(),
  budget: z.enum(["free", "low", "any"]).optional(),
  examConstraints: z.boolean().optional(),
});

export async function saveSkills(userId: string, applicationId: string, input: z.infer<typeof skillsPatchSchema>) {
  const { selectedIds, revisionId, ...prefs } = input;
  const { app, revision } = await currentRevision(userId, applicationId, revisionId);
  if (Object.keys(prefs).length) await prisma.application.update({ where: { id: app.id }, data: prefs });
  if (selectedIds) {
    const analysis = await prisma.skillAnalysis.findUnique({ where: { revisionId: revision.id } });
    if (!analysis) throw new ApiError(409, "no_skills", "Generate the skill analysis first.");
    const known = new Set((analysis.gaps as unknown as SkillGap[]).flatMap((g) => g.recommendations.map((r) => r.id)));
    await prisma.skillAnalysis.update({ where: { id: analysis.id }, data: { selectedIds: selectedIds.filter((id) => known.has(id)) } });
  }
}

/** Remove the app's line and requirement ids the model sometimes cites in the letter, e.g. "(projects-2, skills-1)". */
export function stripIdTags(text: string, ids: Set<string>): string {
  return text.replace(/[ \t]*[([]\s*([\w-]+(?:\s*[,;]\s*[\w-]+)*)\s*[)\]]/g, (m, list: string) => (list.split(/\s*[,;]\s*/).every((id) => ids.has(id)) ? "" : m));
}

export async function generateCoverLetter(userId: string, applicationId: string) {
  const { app, revision, analysis, requirements } = await analysedRevision(userId, applicationId);
  return withLock(`letter:${revision.id}`, async () => {
    const { approved, approvedText, revision: withSuggestions } = await approvedCv(userId, applicationId);
    const provider = providerFor(userId);
    const body = approved.filter((s) => s.id !== "header"); // name and contact details stay here
    const letter = coverLetterSchema.parse(
      await provider.generateCoverLetter({ company: app.company, role: app.role, applicationType: app.applicationType, requirements, coverage: analysis.coverage, approvedSections: body }),
    );
    // Warnings name requirements by their text, never by the app's internal ids ("r5").
    const reqText = new Map(requirements.map((r) => [r.id, r.text]));
    letter.warnings = letter.warnings.map((w) =>
      w.replace(/\s*\(?(?:requirement\s+)?(?:id\s+)?\b(r\d+)\b\)?/gi, (m, id: string) => (reqText.has(id) ? ` "${reqText.get(id)}"` : m)).trim(),
    );
    const lineIds = new Set(allBlocks(body).map((b) => b.id));
    letter.text = stripIdTags(letter.text, new Set([...lineIds, ...reqText.keys()]));
    letter.evidenceNotes = letter.evidenceNotes.filter((n) => lineIds.has(n.blockId) && requirements.some((r) => r.id === n.requirementId));
    letter.warnings.unshift(...letterChecks(letter.text, approvedText, revision.jobAdvert, app));
    const meta = { warnings: letter.warnings, evidenceNotes: letter.evidenceNotes, mode: provider.mode, provider: provider.name, generatedAt: new Date().toISOString() };
    const fields = { coverLetter: letter.text, coverLetterMeta: meta, snapshotFingerprint: approvedFingerprint(withSuggestions.suggestions) };
    await prisma.applicationPack.upsert({ where: { revisionId: revision.id }, create: { revisionId: revision.id, checkedIds: [], ...fields }, update: fields });
  });
}

export const packPatchSchema = z.object({
  revisionId: z.string(),
  coverLetter: z.string().max(LIMITS.coverLetterChars, "The cover letter is too long.").optional(),
  checkedIds: z.array(z.string().max(160)).max(100).optional(),
});

export async function savePack(userId: string, applicationId: string, input: z.infer<typeof packPatchSchema>) {
  const { revisionId, ...fields } = input;
  const { app, revision } = await currentRevision(userId, applicationId, revisionId);
  let coverLetterMeta: object | undefined;
  if (fields.coverLetter !== undefined) {
    // A saved letter is checked again: the draft's own notes stay, the check's warnings are replaced.
    const { approvedText } = await approvedCv(userId, applicationId);
    const pack = await prisma.applicationPack.findUnique({ where: { revisionId }, select: { coverLetterMeta: true } });
    const meta = (pack?.coverLetterMeta ?? { evidenceNotes: [], mode: "user", provider: "user", generatedAt: new Date().toISOString() }) as { warnings?: string[] };
    const notes = (meta.warnings ?? []).filter((w) => !w.startsWith(CHECK));
    coverLetterMeta = { ...meta, warnings: [...letterChecks(fields.coverLetter, approvedText, revision.jobAdvert, app), ...notes] };
  }
  await prisma.applicationPack.upsert({
    where: { revisionId },
    create: { revisionId, coverLetter: fields.coverLetter ?? "", checkedIds: fields.checkedIds ?? [], coverLetterMeta },
    update: { ...fields, coverLetterMeta },
  });
}

export async function generateQuestion(userId: string, applicationId: string) {
  const { app, analysis, requirements } = await analysedRevision(userId, applicationId);
  return withLock(`question:${applicationId}`, async () => {
    const previous = await prisma.interviewAttempt.findMany({ where: { applicationId }, select: { questionId: true, question: true } });
    const provider = providerFor(userId);
    const q = interviewQuestionSchema.parse(
      await provider.generateInterviewQuestion({
        company: app.company,
        role: app.role,
        requirements,
        coverage: analysis.coverage,
        previousQuestionIds: previous.map((p) => p.questionId),
        previousQuestions: previous.map((p) => p.question),
      }),
    );
    if (previous.some((p) => p.questionId === q.questionId)) q.questionId = `${q.questionId}-${previous.length + 1}`;
    return prisma.interviewAttempt.create({ data: { applicationId, ...q, mode: provider.mode, provider: provider.name } });
  });
}

export const answerSchema = z.object({
  attemptId: z.string(),
  answer: z.string().trim().min(1, "Write an answer first.").max(LIMITS.answerChars, "Answers are limited to 5,000 characters."),
});

export async function giveFeedback(userId: string, applicationId: string, input: z.infer<typeof answerSchema>) {
  await getOwned(userId, applicationId);
  const attempt = await prisma.interviewAttempt.findFirst({ where: { id: input.attemptId, applicationId } });
  if (!attempt) throw notFound();
  const provider = providerFor(userId);
  const feedback = interviewFeedbackSchema.parse(
    await provider.provideInterviewFeedback({ question: { questionId: attempt.questionId, question: attempt.question, competency: attempt.competency }, answer: input.answer }),
  );
  return prisma.interviewAttempt.update({ where: { id: attempt.id }, data: { answer: input.answer, feedback } });
}

export const chatSchema = z.object({
  message: z.string().trim().min(1).max(LIMITS.chatChars, "Messages are limited to 2,000 characters."),
  stage: z.number().int().min(1).max(5),
});

/** Chat gets only this application's context (including the CV without its header), resolved on the server. It cannot change any state except the chat log. */
export async function chat(userId: string, applicationId: string, input: z.infer<typeof chatSchema>) {
  const app = await getOwned(userId, applicationId);
  const revision = app.currentRevisionId
    ? await prisma.inputRevision.findUnique({ where: { id: app.currentRevisionId }, include: { suggestions: true, skillAnalysis: { select: { id: true } }, pack: { select: { coverLetter: true } } } })
    : null;
  const [research, practised] = await Promise.all([
    prisma.companyResearch.findUnique({ where: { applicationId } }),
    prisma.interviewAttempt.count({ where: { applicationId, answer: { not: null } } }),
  ]);
  const analysis = revision?.analysis as RevisionAnalysis | null | undefined;
  const suggestions = revision?.suggestions ?? [];
  const insights = research ? companyInsightsSchema.parse(research.data) : null;
  const context: ChatContext = {
    company: app.company,
    role: app.role,
    stage: input.stage,
    hasInputs: Boolean(revision),
    counts: {
      pending: suggestions.filter((s) => s.status === "pending").length,
      accepted: suggestions.filter((s) => s.status === "accepted").length,
      rejected: suggestions.filter((s) => s.status === "rejected").length,
    },
    suggestions: suggestions.map((s) => ({ id: s.id, reason: s.reason, requirementIds: s.requirementIds as string[], status: s.status })),
    requirements: ((revision?.requirements ?? []) as Requirement[]).map((r) => ({
      ...r,
      status: analysis?.coverage.find((c) => c.requirementId === r.id)?.status ?? "unknown",
    })),
    research: insights && { stages: insights.stages.map((s) => s.name), sourceTypes: insights.sources.map((s) => s.type), isGeneric: insights.isGeneric },
    done: { skillPlan: Boolean(revision?.skillAnalysis), coverLetter: Boolean(revision?.pack?.coverLetter), interviewAnswers: practised },
    // The header (name and contact details) is never sent.
    cv: revision ? renderCvText((revision.cvSections as CvSection[]).filter((s) => s.id !== "header")) : null,
    answers: { goals: app.goals, careerGap: app.careerGapNote, hoursPerWeek: app.hoursPerWeek, budget: app.budget, examConstraints: app.examConstraints },
  };
  const provider = getChatProvider();
  // Each live message costs money: cap it per user (shortcut: per-process limit, as for logins).
  if (provider.mode === "live") rateLimit(`chat:${userId}`, 30, 10 * 60_000);
  // History from the same mode only, so mock replies are never passed off as live context.
  const history = (await prisma.chatMessage.findMany({ where: { applicationId, mode: provider.mode }, orderBy: { createdAt: "desc" }, take: LIMITS.chatHistory }))
    .reverse()
    .map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));

  // Requests to act are answered by the app, so no model can claim it changed the application.
  const reply = isActionRequest(input.message)
    ? { reply: ACTION_REFUSAL, references: [], limitations: null }
    : chatReplySchema.parse(await provider.chat({ message: input.message, history, context }));
  // Keep only references to things that exist in this application.
  const known = new Set([...context.suggestions.map((s) => s.id), ...context.requirements.map((r) => r.id), "1", "2", "3", "4", "5"]);
  reply.references = reply.references.filter((r) => known.has(r.id));
  const now = Date.now();
  await prisma.$transaction([
    prisma.chatMessage.create({ data: { applicationId, role: "user", content: input.message, mode: provider.mode, createdAt: new Date(now) } }),
    prisma.chatMessage.create({
      data: { applicationId, role: "assistant", content: reply.reply, meta: { references: reply.references, limitations: reply.limitations }, mode: provider.mode, createdAt: new Date(now + 1) },
    }),
  ]);
}
