import { requireUser } from "@/lib/auth";
import { ApiError, route } from "@/lib/security/api";
import { eventsCsv } from "@/lib/study";

/** Facilitator export of metadata-only events. Disabled unless STUDY_EXPORT_ENABLED=true. */
export const GET = route(async () => {
  await requireUser();
  if (process.env.STUDY_EXPORT_ENABLED !== "true") throw new ApiError(404, "not_found", "Not found.");
  return new Response(await eventsCsv(), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="study-events.csv"', "Cache-Control": "no-store" },
  });
});
