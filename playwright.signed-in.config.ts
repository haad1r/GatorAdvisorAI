import { defineConfig, devices } from "@playwright/test"

/*
 * Signed-in browser tests against the real APIs, Clerk dev instance and
 * Supabase from .env.local. Each run creates one throwaway Clerk user and
 * deletes it and all its rows afterwards. `npm run test:e2e:signed-in`.
 * Never reuses a running server: it must have every endpoint live.
 */
const PORT = 3002

export default defineConfig({
  testDir: "e2e/signed-in",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  // A fresh dev server compiles each page on first visit.
  timeout: 180_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? "github" : "list",
  globalSetup: "./e2e/signed-in/global-setup.ts",
  globalTeardown: "./e2e/signed-in/global-teardown.ts",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    ...devices["Desktop Chrome"],
    viewport: { width: 1280, height: 800 },
  },
  webServer: {
    command: `npm run dev -- -p ${PORT}`,
    url: `http://localhost:${PORT}/sign-in`,
    reuseExistingServer: false,
    timeout: 180_000,
    // GEMINI_API_KEY is blanked on purpose: the journey must never call the paid model (it wins over .env.local, even empty).
    env: { NEXT_PUBLIC_API_MOCKS: "false", NEXT_PUBLIC_API_LIVE: "", NEXT_DIST_DIR: ".next-signed-in", GEMINI_API_KEY: "" },
  },
})
