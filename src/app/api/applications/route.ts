import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { readJson, route } from "@/lib/security/api";
import { createApplication, createSampleApplication, listApplications } from "@/lib/workflows/applications";

export const GET = route(async () => {
  const user = await requireUser();
  return Response.json({ applications: await listApplications(user.id) });
});

export const POST = route(async (req) => {
  const user = await requireUser();
  const { sample } = await readJson(req, z.object({ sample: z.boolean().default(false) }));
  const app = sample ? await createSampleApplication(user.id) : await createApplication(user.id);
  return Response.json({ id: app.id }, { status: 201 });
});
