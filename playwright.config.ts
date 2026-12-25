import { defineConfig } from "@playwright/test";

/** Runs against the built standalone app. No GPU is needed: Chromium draws in software, at the lowest tier. */
export default defineConfig({
  testDir: "e2e",
  timeout: 150_000,
  workers: 1,
  webServer: { command: "LAB=1 pnpm --filter @lifeweave/standalone build && pnpm --filter @lifeweave/standalone preview", port: 4173, reuseExistingServer: true, timeout: 120_000 },
  use: {
    baseURL: "http://localhost:4173",
    launchOptions: { executablePath: process.env.CHROMIUM || undefined, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] },
  },
});
