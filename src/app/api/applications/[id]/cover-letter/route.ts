import { requireUser } from "@/lib/auth";
import { route } from "@/lib/security/api";
import { getWorkspaceState } from "@/lib/workflows/applications";
import { generateCoverLetter } from "@/lib/workflows/stages";

export const POST = route(async (_req, { params }) => {
  const user = await requireUser();
  const { id } = await params;
  await generateCoverLetter(user.id, id);
  return Response.json({ state: await getWorkspaceState(user.id, id) });
});
