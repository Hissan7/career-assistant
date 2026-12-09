import { requireUser } from "@/lib/auth";
import { route } from "@/lib/security/api";
import { sampleInputs } from "@/lib/workflows/applications";

/** Synthetic sample CV and advert (fictional people and company). */
export const GET = route(async () => {
  await requireUser();
  return Response.json(sampleInputs());
});
