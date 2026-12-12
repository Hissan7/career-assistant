import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;

// E2E runs against a dev server with its own throwaway SQLite DB and the mock provider.
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90_000,
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `node -e "require('fs').rmSync('prisma/e2e.db',{force:true})" && npx prisma migrate deploy && npx next dev -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    timeout: 180_000,
    reuseExistingServer: false,
    // Blank, not unset, so values from .env can't fill them in: e2e must never reach Turso or OpenAI.
    env: {
      DATABASE_URL: "file:./e2e.db",
      AUTH_SECRET: "e2e-secret-e2e-secret-e2e-secret-012345",
      AI_PROVIDER: "mock",
      CHAT_PROVIDER: "mock",
      OPENAI_API_KEY: "",
      TURSO_DATABASE_URL: "",
      TURSO_AUTH_TOKEN: "",
      STUDY_LOGGING: "on",
    },
  },
});
