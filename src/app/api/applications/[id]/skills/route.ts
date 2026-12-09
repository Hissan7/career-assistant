import { requireUser } from "@/lib/auth";
import { readJson, route } from "@/lib/security/api";
import { getWorkspaceState } from "@/lib/workflows/applications";
import { generateSkills, saveSkills, skillsPatchSchema } from "@/lib/workflows/stages";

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
