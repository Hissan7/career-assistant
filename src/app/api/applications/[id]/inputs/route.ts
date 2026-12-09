import { requireUser } from "@/lib/auth";
import { readJson, route } from "@/lib/security/api";
import { getWorkspaceState } from "@/lib/workflows/applications";
import { confirmInputs, inputsSchema } from "@/lib/workflows/review";

export const POST = route(async (req, { params }) => {
  const user = await requireUser();
  const { id } = await params;
  const result = await confirmInputs(user.id, id, await readJson(req, inputsSchema));
  return Response.json({ ...result, state: await getWorkspaceState(user.id, id) });
});
