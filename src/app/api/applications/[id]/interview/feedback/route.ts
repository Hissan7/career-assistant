import { requireUser } from "@/lib/auth";
import { readJson, route } from "@/lib/security/api";
import { getWorkspaceState } from "@/lib/workflows/applications";
import { giveFeedback, answerSchema } from "@/lib/workflows/stages";

// Live AI calls can take a while; Vercel stops a function at this limit (seconds).
export const maxDuration = 60;

export const POST = route(async (req, { params }) => {
  const user = await requireUser();
  const { id } = await params;
  await giveFeedback(user.id, id, await readJson(req, answerSchema));
  return Response.json({ state: await getWorkspaceState(user.id, id) });
});
