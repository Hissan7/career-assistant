import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";

// Prisma Migrate can't connect to Turso, so this applies the SQL that Prisma generated in
// prisma/migrations, once each and in order. Each migration and its record commit together.

const url = process.env.TURSO_DATABASE_URL;
if (!url) throw new Error("Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN first (see README, Deploying to Vercel).");
const db = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN });

await db.execute("CREATE TABLE IF NOT EXISTS _applied_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)");
const done = new Set((await db.execute("SELECT name FROM _applied_migrations")).rows.map((r) => String(r.name)));
const dir = path.join(import.meta.dirname, "migrations");
const pending = readdirSync(dir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && !done.has(d.name))
  .map((d) => d.name)
  .sort();

for (const name of pending) {
  const sql = readFileSync(path.join(dir, name, "migration.sql"), "utf8");
  await db.executeMultiple(`BEGIN;\n${sql}\nINSERT INTO _applied_migrations VALUES ('${name}', '${new Date().toISOString()}');\nCOMMIT;`);
  console.log(`Applied ${name}`);
}
console.log(pending.length ? "Turso database is up to date." : "Nothing to apply: Turso database is already up to date.");
db.close();
