import { spawn, execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runLoadBenchmark } from "./load-benchmark.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(FRONTEND_DIR, "..");
const BACKEND_API_DIR = path.join(REPO_ROOT, "backend", "FieldZenPro.Api");
const API_DLL = path.join(BACKEND_API_DIR, "bin", "Release", "net8.0", "FieldZenPro.Api.dll");

const DB_NAME = `FZP_FullQA_${Date.now()}`;
const API_ORIGIN = "http://localhost:5269";
const PREVIEW_ORIGIN = "http://localhost:4173";

async function waitForHttp(url, timeoutMs = 90_000) {
    const deadline = Date.now() + timeoutMs;
    let lastErr = "";
    while (Date.now() < deadline) {
        try {
            const res = await fetch(url);
            if (res.ok) return;
            lastErr = `HTTP ${res.status}`;
        } catch (err) {
            lastErr = err?.message || String(err);
        }
        await new Promise((r) => setTimeout(r, 750));
    }
    throw new Error(`Timed out waiting for ${url} (${lastErr})`);
}

function dropQaDatabase() {
    try {
        execFileSync(
            "sqlcmd",
            [
                "-S",
                "(localdb)\\MSSQLLocalDB",
                "-Q",
                `IF DB_ID(N'${DB_NAME}') IS NOT NULL BEGIN ALTER DATABASE [${DB_NAME}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [${DB_NAME}]; END`,
            ],
            { stdio: "ignore" }
        );
        console.log(`[CLEANUP] Dropped temporary LocalDB database ${DB_NAME}`);
    } catch {
        // Best-effort cleanup
    }
}

async function main() {
    let apiProc = null;
    let previewProc = null;

    try {
        console.log(`=== 1. Starting FieldZenPro.Api on ${API_ORIGIN} (Isolated DB: ${DB_NAME}) ===`);
        apiProc = spawn("dotnet", [API_DLL, "--urls", API_ORIGIN], {
            cwd: BACKEND_API_DIR,
            env: {
                ...process.env,
                ASPNETCORE_ENVIRONMENT: "Testing",
                ConnectionStrings__DefaultConnection: `Server=(localdb)\\MSSQLLocalDB;Database=${DB_NAME};Trusted_Connection=True;MultipleActiveResultSets=true;TrustServerCertificate=True;`,
                JwtSettings__Key: "qa-e2e-signing-secret-key-0123456789-abcdef-fieldzenpro",
                JwtSettings__Issuer: "FieldZenPro",
                JwtSettings__Audience: "FieldZenPro_Users",
                Platform__OwnerEmails__0: "owner@fieldzenpro.test",
                AI__Provider: "Fake",
                EmailSettings__SmtpServer: "",
                EmailSettings__Password: "",
                App__FrontendBaseUrl: PREVIEW_ORIGIN,
                Logging__LogLevel__Default: "Warning",
            },
            stdio: ["ignore", "ignore", "pipe"],
        });

        apiProc.stderr.on("data", (chunk) => {
            const s = chunk.toString().trim();
            if (s) console.error(`[API STDERR] ${s}`);
        });

        await waitForHttp(`${API_ORIGIN}/api/health`, 90_000);
        console.log("=== FieldZenPro.Api is HEALTHY and migrations applied ===");

        console.log(`=== 2. Starting Vite Production Preview on ${PREVIEW_ORIGIN} ===`);
        const npxCmd = process.platform === "win32" ? "npx.cmd" : "npx";
        previewProc = spawn(npxCmd, ["vite", "preview", "--port", "4173", "--host", "localhost", "--strictPort"], {
            cwd: FRONTEND_DIR,
            shell: process.platform === "win32",
            stdio: ["ignore", "ignore", "ignore"],
        });

        await waitForHttp(`${PREVIEW_ORIGIN}/landing.html`, 30_000);
        console.log("=== Vite Production Preview is READY ===");

        console.log("=== 3. Running Real-Browser Playwright E2E Suite (Headless Edge Chromium) ===");
        execFileSync(npxCmd, ["playwright", "test"], {
            cwd: FRONTEND_DIR,
            shell: process.platform === "win32",
            env: {
                ...process.env,
                E2E_BASE_URL: PREVIEW_ORIGIN,
                E2E_API_URL: `${API_ORIGIN}/api`,
            },
            stdio: "inherit",
        });

        console.log("=== 4. Running 50-Concurrent-User Load & Race-Condition Benchmark ===");
        process.env.E2E_API_URL = `${API_ORIGIN}/api`;
        const metrics = await runLoadBenchmark();
        console.log("\n=== FULL QA & LOAD BENCHMARK SUCCEEDED ===", JSON.stringify(metrics, null, 2));
    } finally {
        if (previewProc && !previewProc.killed) {
            try {
                if (process.platform === "win32") {
                    execFileSync("taskkill", ["/PID", String(previewProc.pid), "/T", "/F"], { stdio: "ignore" });
                } else {
                    previewProc.kill("SIGTERM");
                }
            } catch {}
        }
        if (apiProc && !apiProc.killed) {
            try {
                if (process.platform === "win32") {
                    execFileSync("taskkill", ["/PID", String(apiProc.pid), "/T", "/F"], { stdio: "ignore" });
                } else {
                    apiProc.kill("SIGTERM");
                }
            } catch {}
        }
        await new Promise((r) => setTimeout(r, 1000));
        dropQaDatabase();
    }
}

main().catch((err) => {
    console.error("\n[QA FAILURE]", err);
    process.exit(1);
});
