import { z } from "zod";
import { prisma } from "@/lib/db";

// Privacy-preserving study log: allowlisted event types and metadata only. Never
// accepts free text, CV content, answers, names or user IDs.

export const EVENT_TYPES = [
  "stage_viewed",
  "upload_succeeded",
  "upload_failed",
  "analysis_started",
  "analysis_completed",
  "analysis_failed",
  "suggestion_accepted",
  "suggestion_rejected",
  "suggestion_edited",
  "suggestion_edit_approved",
  "suggestion_reset",
  "explanation_opened",
  "source_opened",
  "research_generated",
  "skills_generated",
  "skill_selected",
  "cover_letter_generated",
  "export_completed",
  "interview_question_generated",
  "interview_feedback_shown",
  "chat_message_sent",
  "error",
] as const;

export const studyEventSchema = z
  .object({
    sessionId: z.string().regex(/^[a-zA-Z0-9-]{8,64}$/),
    type: z.enum(EVENT_TYPES),
    stage: z.number().int().min(1).max(5).optional(),
    status: z.string().regex(/^[a-z_]{1,40}$/).optional(),
    durationMs: z.number().int().min(0).max(86_400_000).optional(),
  })
  .strict();

export const studyLoggingEnabled = () => process.env.STUDY_LOGGING !== "off";

export async function recordEvent(input: z.infer<typeof studyEventSchema>) {
  if (!studyLoggingEnabled()) return false;
  await prisma.studyEvent.create({ data: input });
  return true;
}

export async function clearSession(sessionId: string) {
  const { count } = await prisma.studyEvent.deleteMany({ where: { sessionId } });
  return count;
}

export async function eventsCsv(): Promise<string> {
  const rows = await prisma.studyEvent.findMany({ orderBy: { createdAt: "asc" } });
  const lines = rows.map((r) => [r.sessionId, r.type, r.stage ?? "", r.status ?? "", r.durationMs ?? "", r.createdAt.toISOString()].join(","));
  return ["sessionId,type,stage,status,durationMs,createdAt", ...lines].join("\n");
}
