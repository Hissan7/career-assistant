// Isolated, offline test environment: temporary SQLite DB, mock provider, no real secrets.
process.env.DATABASE_URL = "file:./test.db";
process.env.AUTH_SECRET = "test-secret-test-secret-test-secret-0123";
process.env.AI_PROVIDER = "mock";
process.env.STUDY_LOGGING = "on";
