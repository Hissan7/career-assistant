import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { readJson, route } from "@/lib/security/api";
import { clearSession, recordEvent, studyEventSchema } from "@/lib/study";

export const POST = route(async (req) => {
  await requireUser();
  const recorded = await recordEvent(await readJson(req, studyEventSchema));
  return Response.json({ recorded });
});

export const DELETE = route(async (req) => {
  await requireUser();
  const { sessionId } = await readJson(req, z.object({ sessionId: studyEventSchema.shape.sessionId }));
  return Response.json({ deleted: await clearSession(sessionId) });
});
