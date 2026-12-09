import { z } from "zod";
import { createSession, verifyPassword } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ApiError, clearRateLimit, rateLimit, readJson, route } from "@/lib/security/api";

const schema = z.object({ email: z.string().max(200).transform((e) => e.trim().toLowerCase()), password: z.string().max(200) });

export const POST = route(async (req) => {
  const { email, password } = await readJson(req, schema);
  const key = `login:${email}`;
  rateLimit(key, 5, 15 * 60_000);
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !(await verifyPassword(password, user.passwordHash))) throw new ApiError(401, "invalid_credentials", "Email or password is incorrect.");
  clearRateLimit(key);
  await createSession(user.id);
  return Response.json({ ok: true });
});
