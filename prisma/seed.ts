import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

// Local-only synthetic demo account for study sessions. Not a real credential.
const prisma = new PrismaClient();

async function main() {
  const email = "demo@example.com";
  const passwordHash = await bcrypt.hash("demo-password", 12);
  await prisma.user.upsert({ where: { email }, update: {}, create: { email, passwordHash } });
  console.log(`Seeded local demo account: ${email} / demo-password`);
}

main().finally(() => prisma.$disconnect());
