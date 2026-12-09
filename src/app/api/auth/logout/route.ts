import { destroySession } from "@/lib/auth";
import { route } from "@/lib/security/api";

export const POST = route(async () => {
  await destroySession();
  return Response.json({ ok: true });
});
