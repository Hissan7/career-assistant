import { requireUser } from "@/lib/auth";
import { readJson, route } from "@/lib/security/api";
import { getWorkspaceState } from "@/lib/workflows/applications";
import { decideSuggestion, decisionSchema } from "@/lib/workflows/review";

export const PATCH = route(async (req, { params }) => {
  const user = await requireUser();
  const { id, sid } = await params;
  await decideSuggestion(user.id, id, sid, await readJson(req, decisionSchema));
  return Response.json({ state: await getWorkspaceState(user.id, id) });
});
