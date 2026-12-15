import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./test",
  testMatch: "**/*.spec.mjs",
  workers: 1,
  timeout: 60000,
  expect: { timeout: 40000 },
  use: {
    baseURL: "http://localhost:5173",
    channel: process.env.BROWSER_CHANNEL,
  },
  webServer: {
    command: "pnpm dev",
    url: "http://localhost:5173",
    reuseExistingServer: true,
    timeout: 600000,
  },
});
