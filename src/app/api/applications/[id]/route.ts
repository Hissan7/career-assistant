import { requireUser } from "@/lib/auth";
import { readJson, route } from "@/lib/security/api";
import { deleteApplication, getWorkspaceState, patchSchema, updateApplication } from "@/lib/workflows/applications";

export const GET = route(async (_req, { params }) => {
  const user = await requireUser();
  const { id } = await params;
  return Response.json({ state: await getWorkspaceState(user.id, id) });
});

export const PATCH = route(async (req, { params }) => {
  const user = await requireUser();
  const { id } = await params;
  await updateApplication(user.id, id, await readJson(req, patchSchema));
  return Response.json({ state: await getWorkspaceState(user.id, id) });
});

export const DELETE = route(async (_req, { params }) => {
  const user = await requireUser();
  const { id } = await params;
  await deleteApplication(user.id, id);
  return new Response(null, { status: 204 });
});
