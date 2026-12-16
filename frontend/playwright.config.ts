import { defineConfig } from "@playwright/test";

export default defineConfig({
    testDir: "./e2e",
    testMatch: /.*\.e2e\.ts/,
    timeout: 90_000,
    expect: {
        timeout: 15_000,
    },
    fullyParallel: false,
    workers: 1,
    retries: 0,
    reporter: [["list"]],
    use: {
        baseURL: process.env.E2E_BASE_URL || "http://127.0.0.1:4173",
        channel: "msedge",
        headless: true,
        viewport: { width: 1440, height: 900 },
        actionTimeout: 15_000,
        trace: "retain-on-failure",
    },
});
