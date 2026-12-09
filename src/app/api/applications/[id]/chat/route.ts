import { requireUser } from "@/lib/auth";
import { readJson, route } from "@/lib/security/api";
import { getWorkspaceState } from "@/lib/workflows/applications";
import { chat, chatSchema } from "@/lib/workflows/stages";

export const POST = route(async (req, { params }) => {
  const user = await requireUser();
  const { id } = await params;
  await chat(user.id, id, await readJson(req, chatSchema));
  return Response.json({ state: await getWorkspaceState(user.id, id) });
});
