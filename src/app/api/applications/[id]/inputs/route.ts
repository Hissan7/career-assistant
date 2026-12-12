import { requireUser } from "@/lib/auth";
import { readJson, route } from "@/lib/security/api";
import { getWorkspaceState } from "@/lib/workflows/applications";
import { confirmInputs, inputsSchema } from "@/lib/workflows/review";

// Live AI calls can take a while; Vercel stops a function at this limit (seconds).
export const maxDuration = 60;

export const POST = route(async (req, { params }) => {
  const user = await requireUser();
  const { id } = await params;
  const result = await confirmInputs(user.id, id, await readJson(req, inputsSchema));
  return Response.json({ ...result, state: await getWorkspaceState(user.id, id) });
});
