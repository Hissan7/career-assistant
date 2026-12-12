import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { readJson, route } from "@/lib/security/api";
import { getWorkspaceState } from "@/lib/workflows/applications";
import { analyseRevision } from "@/lib/workflows/review";

// Live AI calls can take a while; Vercel stops a function at this limit (seconds).
export const maxDuration = 120;

export const POST = route(async (req, { params }) => {
  const user = await requireUser();
  const { id } = await params;
  const { revisionId } = await readJson(req, z.object({ revisionId: z.string() }));
  const result = await analyseRevision(user.id, id, revisionId);
  return Response.json({ ...result, state: await getWorkspaceState(user.id, id) });
});
