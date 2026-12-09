import { requireUser } from "@/lib/auth";
import { readJson, route } from "@/lib/security/api";
import { getWorkspaceState } from "@/lib/workflows/applications";
import { savePack, packPatchSchema } from "@/lib/workflows/stages";

export const PATCH = route(async (req, { params }) => {
  const user = await requireUser();
  const { id } = await params;
  await savePack(user.id, id, await readJson(req, packPatchSchema));
  return Response.json({ state: await getWorkspaceState(user.id, id) });
});
