import { requireUser } from "@/lib/auth";
import { readJson, route } from "@/lib/security/api";
import { getWorkspaceState } from "@/lib/workflows/applications";
import { generateSkills, saveSkills, skillsPatchSchema } from "@/lib/workflows/stages";

// Live AI calls can take a while; Vercel stops a function at this limit (seconds).
export const maxDuration = 60;

export const POST = route(async (_req, { params }) => {
  const user = await requireUser();
  const { id } = await params;
  await generateSkills(user.id, id);
  return Response.json({ state: await getWorkspaceState(user.id, id) });
});

export const PATCH = route(async (req, { params }) => {
  const user = await requireUser();
  const { id } = await params;
  await saveSkills(user.id, id, await readJson(req, skillsPatchSchema));
  return Response.json({ state: await getWorkspaceState(user.id, id) });
});
