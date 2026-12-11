// Isolated, offline test environment: temporary SQLite DB, mock provider, no real secrets.
process.env.DATABASE_URL = "file:./test.db";
process.env.AUTH_SECRET = "test-secret-test-secret-test-secret-0123";
process.env.AI_PROVIDER = "mock";
process.env.STUDY_LOGGING = "on";
// Overwritten, not deleted, so a later .env load can't fill them in: tests must never reach Turso or OpenAI.
process.env.TURSO_DATABASE_URL = "";
process.env.TURSO_AUTH_TOKEN = "";
process.env.CHAT_PROVIDER = "mock";
process.env.OPENAI_API_KEY = "";
