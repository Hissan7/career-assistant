import { z } from "zod";
import { createSession, hashPassword } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ApiError, rateLimit, readJson, route } from "@/lib/security/api";

const schema = z.object({
  email: z.email("Enter a valid email address.").max(200).transform((e) => e.toLowerCase()),
  password: z.string().min(8, "Use at least 8 characters.").max(200),
});

export const POST = route(async (req) => {
  const { email, password } = await readJson(req, schema);
  rateLimit(`register:${req.headers.get("x-forwarded-for") ?? "local"}`, 20, 15 * 60_000);
  if (await prisma.user.findUnique({ where: { email } })) throw new ApiError(409, "email_taken", "An account with this email already exists.");
  const user = await prisma.user.create({ data: { email, passwordHash: await hashPassword(password) } });
  try {
    await createSession(user.id);
  } catch (err) {
    // Don't leave an account behind that the user can't see was created.
    await prisma.user.delete({ where: { id: user.id } });
    throw err;
  }
  return Response.json({ ok: true }, { status: 201 });
});
