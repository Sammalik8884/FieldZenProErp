import { test, expect } from "@playwright/test";
import crypto from "node:crypto";

const API_URL = process.env.E2E_API_URL || "http://127.0.0.1:5269/api";
const OWNER_EMAIL = "owner@fieldzenpro.test";
const TEST_PASS = "Passw0rd!x";

/** RFC 4648 Base32 decode + RFC 6238 HMAC-SHA1 6-digit TOTP generator */
function generateTotp(secretBase32: string, nowMs = Date.now()): string {
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    const clean = secretBase32.replace(/[\s=-]+/g, "").toUpperCase();
    let bits = 0;
    let value = 0;
    const bytes: number[] = [];
    for (const ch of clean) {
        const idx = alphabet.indexOf(ch);
        if (idx < 0) continue;
        value = (value << 5) | idx;
        bits += 5;
        if (bits >= 8) {
            bytes.push((value >>> (bits - 8)) & 0xff);
            bits -= 8;
        }
    }
    const key = Buffer.from(bytes);
    const step = BigInt(Math.floor(nowMs / 1000 / 30));
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(step);
    const hmac = crypto.createHmac("sha1", key).update(counter).digest();
    const offset = hmac[hmac.length - 1] & 0x0f;
    const binary =
        ((hmac[offset] & 0x7f) << 24) |
        ((hmac[offset + 1] & 0xff) << 16) |
        ((hmac[offset + 2] & 0xff) << 8) |
        (hmac[offset + 3] & 0xff);
    return String(binary % 1_000_000).padStart(6, "0");
}

let atlasToken = "";
let atlasCustomerId = 0;
let atlasProductId = 0;
let atlasQuoteNumber = "";

test.describe.serial("FieldZenPro v2.0 Full Real-Browser E2E QA", () => {
    test("1. Public FieldZenPro-style marketing pages & Interactive Live ERP Sandbox render cleanly with zero '*' and zero legacy MyTech branding", async ({ page }) => {
        const pageErrors: string[] = [];
        page.on("pageerror", (err) => pageErrors.push(err.message));

        for (const path of ["/landing.html", "/about.html", "/blog.html", "/security.html", "/roadmap.html"]) {
            const resp = await page.goto(path, { waitUntil: "domcontentloaded" });
            expect(resp?.status(), `HTTP status for ${path}`).toBe(200);
            const bodyText = await page.locator("body").innerText();
            expect(bodyText).toContain("FzpERP");
            expect(bodyText.toLowerCase()).not.toContain("mytech");
            expect(bodyText, `Visible '*' found on ${path}`).not.toContain("*");
        }

        await page.goto("/landing.html", { waitUntil: "domcontentloaded" });
        const htmlContent = await page.content();
        expect(htmlContent).toContain("#1E3A8A");
        expect(htmlContent).not.toContain("#e42b0c");

        // Exercise all 4 tabs of the embedded Interactive Live ERP Sandbox
        await page.getByRole("button", { name: /2\. ARF & Finance Approvals/i }).click();
        await expect(page.locator("#panel-arf")).toBeVisible();
        await page.getByRole("button", { name: /3\. Multi-Warehouse & POs/i }).click();
        await expect(page.locator("#panel-inventory")).toBeVisible();
        await page.getByRole("button", { name: /4\. Zen AI ERP Copilot/i }).click();
        await expect(page.locator("#panel-copilot")).toBeVisible();
        await page.getByRole("button", { name: /Summarize pending ARFs/i }).click();
        await expect(page.locator("#zenLog")).toContainText("ARF");

        expect(await page.locator("body").innerText()).not.toContain("*");
        expect(pageErrors).toEqual([]);
    });

    test("2. Company Signup UI -> Orderful Login UI -> Dashboard -> Ctrl+K Command Palette -> Company Settings", async ({ page }) => {
        const pageErrors: string[] = [];
        const server500s: string[] = [];
        page.on("pageerror", (err) => pageErrors.push(err.message));
        page.on("response", (res) => {
            if (res.url().includes("/api/") && res.status() >= 500 && res.status() !== 503) {
                server500s.push(`${res.status()} ${res.url()}`);
            }
        });

        // Register Atlas Engineering via real /signup UI (explicitly selecting Pakistan so test is timezone-independent)
        await page.goto("/signup");
        await expect(page.getByRole("heading", { name: /Start with FzpERP/i })).toBeVisible();
        expect(await page.locator("body").innerText()).not.toContain("*");
        await page.locator("#signup-fullname").fill("Bilal Ahmed");
        await page.locator("#signup-company").fill("Atlas Engineering Pakistan");
        await page.getByTestId("signup-country-select").selectOption("PK");
        await page.locator("#signup-email").fill("ceo.atlas@fieldzenpro.test");
        await page.locator("#signup-password").fill(TEST_PASS);
        await page.getByRole("button", { name: /Create Workspace/i }).click();

        // Wait for redirect to /login
        await page.waitForURL("**/login", { timeout: 15_000 });
        await expect(page.getByRole("heading", { name: /Sign in to FzpERP/i })).toBeVisible();
        expect(await page.locator("body").innerText()).not.toContain("*");

        // Sign in via real /login UI
        await page.locator("#login-email").fill("ceo.atlas@fieldzenpro.test");
        await page.locator("#login-password").fill(TEST_PASS);
        await page.getByRole("button", { name: /Sign In/i }).click();

        // Should land on /dashboard
        await page.waitForURL("**/dashboard", { timeout: 20_000 });
        await expect(page.locator("body")).toContainText("Atlas Engineering Pakistan");

        // Grab JWT from sessionStorage for API seeding assertions
        atlasToken = (await page.evaluate(() => sessionStorage.getItem("token"))) || "";
        expect(atlasToken.length).toBeGreaterThan(20);

        // Press Ctrl+K to open Global Command Palette and jump to Company Settings
        await page.keyboard.press("Control+k");
        const cmdInput = page.locator("[cmdk-input]");
        await expect(cmdInput).toBeVisible();
        await cmdInput.fill("Company Settings");
        await page.keyboard.press("Enter");

        await page.waitForURL("**/settings/company", { timeout: 15_000 });
        await expect(page.locator("body")).toContainText("Atlas Engineering Pakistan");

        expect(pageErrors).toEqual([]);
        expect(server500s).toEqual([]);
    });

    test("3. Core ERP Operations (Client, Product, Quotation, 409 Optimistic Concurrency & Tabbed Project Documents)", async ({ page, request }) => {
        const pageErrors: string[] = [];
        page.on("pageerror", (err) => pageErrors.push(err.message));

        const headers = { Authorization: `Bearer ${atlasToken}` };

        // 1. Create Client "Engro Polymer Karachi"
        const custRes = await request.post(`${API_URL}/Customers`, {
            headers,
            data: {
                name: "Engro Polymer Karachi",
                companyName: "Engro Polymer Karachi",
                email: "procurement@engro.test",
                phone: "+92 21 3529 7000",
                address: "Port Qasim, Karachi",
                isProspect: false,
            },
        });
        expect(custRes.ok()).toBeTruthy();
        const custJson = await custRes.json();
        atlasCustomerId = custJson.id;
        expect(atlasCustomerId).toBeGreaterThan(0);

        // Verify 409 Optimistic Concurrency on stale RowVersion update
        const custGet = await request.get(`${API_URL}/Customers/${atlasCustomerId}`, { headers });
        const custLatest = await custGet.json();
        const staleRowVersion = custLatest.rowVersion;
        expect(Boolean(staleRowVersion)).toBeTruthy();

        const update1 = await request.put(`${API_URL}/Customers/${atlasCustomerId}`, {
            headers,
            data: {
                ...custLatest,
                name: "Engro Polymer Karachi",
                phone: "+92 21 3529 7001",
                rowVersion: staleRowVersion,
            },
        });
        expect(update1.ok()).toBeTruthy();

        // Second update with stale RowVersion MUST be rejected with 409 Conflict!
        const updateStale = await request.put(`${API_URL}/Customers/${atlasCustomerId}`, {
            headers,
            data: {
                ...custLatest,
                name: "Engro Polymer Karachi",
                phone: "+92 21 3529 9999",
                rowVersion: staleRowVersion,
            },
        });
        expect(updateStale.status()).toBe(409);

        // 2. Create Category + Catalog Product "Fike Photoelectric Smoke Detector"
        const catRes = await request.post(`${API_URL}/Categories`, {
            headers,
            data: { name: "Fire Detection Systems", description: "Addressable Fire Alarm" },
        });
        expect(catRes.ok()).toBeTruthy();
        const catJson = await catRes.json();

        const prodRes = await request.post(`${API_URL}/Product/create-manual`, {
            headers,
            multipart: {
                name: "Fike Photoelectric Smoke Detector 63-1052",
                categoryId: String(catJson.id),
                price: "15000",
                brand: "Fike",
                itemCode: "FK-63-1052",
                description: "Addressable Photoelectric Smoke Detector with Base",
            },
        });
        expect(prodRes.ok()).toBeTruthy();
        const prodCreated = await prodRes.json();
        atlasProductId = prodCreated.id;
        expect(atlasProductId).toBeGreaterThan(0);

        // 3. Create Historical Approved Quotation for Engro Polymer @ PKR 18,500
        const quoteRes = await request.post(`${API_URL}/Quotation`, {
            headers,
            data: {
                customerId: atlasCustomerId,
                currency: "PKR",
                exchangeRate: 1,
                gstPercentage: 18,
                quoteMode: "Local",
                supplyColumnMode: "Both",
                projectCode: "FPS",
                quoteHeadline: "Port Qasim Fire Alarm Phase 1",
                items: [
                    {
                        productId: atlasProductId,
                        quantity: 10,
                        itemType: "Local",
                        finalPriceOverride: 18500,
                        unit: "Nos",
                        referenceNumber: "1.1",
                    },
                ],
            },
        });
        expect(quoteRes.ok()).toBeTruthy();
        const quoteJson = await quoteRes.json();
        atlasQuoteNumber = quoteJson.quoteNumber;
        expect(atlasQuoteNumber).toContain("QT-");

        // 4. Sign into browser UI and verify Quotations DataTable, Zero-Scroll Quotation Editor & Tabbed Project Documents
        await page.goto("/login");
        await page.locator("#login-email").fill("ceo.atlas@fieldzenpro.test");
        await page.locator("#login-password").fill(TEST_PASS);
        await page.getByRole("button", { name: /Sign In/i }).click();
        await page.waitForURL("**/dashboard");

        await page.goto("/quotations");
        await expect(page.locator("body")).toContainText(atlasQuoteNumber);
        await expect(page.locator("body")).toContainText("Engro Polymer Karachi");

        await page.goto(`/quotations/edit/${quoteJson.id}`);
        await expect(page.locator("body")).toContainText("1. Client & Setup");
        await expect(page.locator("body")).toContainText("2. Line Items");

        // Verify Tabbed Project Documents page loads cleanly on ?tab=incidents without vertical scroll wall
        await page.goto("/project-documents?tab=incidents");
        await expect(page.locator("body")).toContainText("Incident");

        expect(pageErrors).toEqual([]);
    });

    test("4. Zen* AI Copilot (Ctrl+J) Chat, Action Proposal Confirmation & BOQ -> Historical-Price-Matched Draft Quotation", async ({ page }) => {
        const pageErrors: string[] = [];
        page.on("pageerror", (err) => pageErrors.push(err.message));

        await page.goto("/login");
        await page.locator("#login-email").fill("ceo.atlas@fieldzenpro.test");
        await page.locator("#login-password").fill(TEST_PASS);
        await page.getByRole("button", { name: /Sign In/i }).click();
        await page.waitForURL("**/dashboard");

        // Open Zen* Copilot via Header "Ask Zen*" button (or Ctrl+.)
        await page.getByRole("button", { name: /Ask Zen/i }).first().click();
        await expect(page.locator("body")).toContainText("COMPANY COPILOT");

        // 1. Ask Zen about company quotations
        const chatComposer = page.locator("textarea").first();
        await chatComposer.fill("Show our latest quotations");
        await chatComposer.press("Enter");
        await expect(page.locator("body")).toContainText(atlasQuoteNumber, { timeout: 20_000 });

        // 2. Ask Zen to propose creating a new customer -> Confirm & Execute
        await chatComposer.fill('create customer "Karachi Metro Controls"');
        await chatComposer.press("Enter");
        const confirmBtn = page.getByRole("button", { name: /Confirm & Execute/i });
        await expect(confirmBtn).toBeVisible({ timeout: 20_000 });
        await confirmBtn.click();
        await expect(page.locator("body")).toContainText(/Confirmed/i, { timeout: 15_000 });

        // 3. Switch to BOQ -> Quote tab and generate a Draft Quotation from pasted BOQ lines
        await page.getByRole("button", { name: /BOQ → Quote/i }).click();
        await expect(page.locator("body")).toContainText("1. Client & Historical Pricing Context");

        // Select "Engro Polymer Karachi" so customer-specific historical quote rate (PKR 18,500) is matched!
        const clientSelect = page.locator("select").first();
        await expect(clientSelect).toContainText("Engro Polymer Karachi", { timeout: 15_000 });
        await clientSelect.selectOption(String(atlasCustomerId));

        await page.getByRole("button", { name: /Paste BOQ Lines/i }).click();
        const boqTextarea = page.locator("textarea").first();
        await boqTextarea.fill(
            "1.1 | Addressable Photoelectric Smoke Detector 63-1052 | Nos | 6\n1.2 | Bespoke Explosion Proof Beacon | Nos | 2"
        );

        await page.getByRole("button", { name: /Generate Draft Quotation/i }).click();

        // Verify Draft Quotation ready + Historical Quote match (@ PKR 18,500) + Unmatched Review Needed
        await expect(page.locator("body")).toContainText("Draft Quotation Ready", { timeout: 20_000 });
        await expect(page.locator("body")).toContainText("Customer History");
        await expect(page.locator("body")).toContainText("18,500");

        // Click "Open Draft in Quotation Editor" -> navigates straight to /quotations/edit/:id
        await page.getByRole("button", { name: /Open Draft in Quotation Editor/i }).click();
        await page.waitForURL("**/quotations/edit/**", { timeout: 15_000 });
        await expect(page.locator("body")).toContainText("2. Line Items");

        expect(pageErrors).toEqual([]);
    });

    test("5. Super Admin Control Center (/platform): TOTP Enrollment, Company Provisioning, Read-Only Impersonation & Isolated Purge", async ({ page, request }) => {
        const pageErrors: string[] = [];
        page.on("pageerror", (err) => pageErrors.push(err.message));

        // Ensure Platform Owner app account exists
        const regOwner = await request.post(`${API_URL}/Auth/register`, {
            data: {
                fullName: "FieldZenPro Owner",
                companyName: "FieldZenPro HQ",
                email: OWNER_EMAIL,
                password: TEST_PASS,
            },
        });
        expect(regOwner.ok()).toBeTruthy();

        // 1. Navigate to /platform/login and complete real RFC 6238 TOTP Enrollment in browser
        await page.goto("/platform/login");
        await expect(page.getByRole("heading", { name: /Platform Control Center/i })).toBeVisible();
        await page.getByPlaceholder("owner@fieldzenpro.com").fill(OWNER_EMAIL);
        await page.locator('input[type="password"]').fill(TEST_PASS);
        await page.getByRole("button", { name: /Continue to 2FA Verification/i }).click();

        await expect(page.getByRole("heading", { name: /Enroll Two-Factor Authentication/i })).toBeVisible();
        const rawSecretText = await page.locator("code").first().innerText();
        const cleanSecret = rawSecretText.replace(/\s+/g, "");
        expect(cleanSecret.length).toBeGreaterThanOrEqual(16);

        const totpCode = generateTotp(cleanSecret);
        await page.getByPlaceholder("000000").fill(totpCode);
        await page.getByRole("button", { name: /Confirm & Generate Recovery Codes/i }).click();

        // 10 Single-Use Recovery Codes vault screen
        await expect(page.getByRole("heading", { name: /10 Single-Use Recovery Codes/i })).toBeVisible();
        await page.locator('input[type="checkbox"]').check();
        await page.getByRole("button", { name: /Enter Platform Control Center/i }).click();

        // Land on /platform Overview
        await page.waitForURL("**/platform", { timeout: 15_000 });
        await expect(page.locator("body")).toContainText("Atlas Engineering Pakistan");

        const platformToken = (await page.evaluate(() => sessionStorage.getItem("fzp_platform_token"))) || "";
        expect(platformToken.length).toBeGreaterThan(20);
        const platHeaders = { Authorization: `Bearer ${platformToken}` };

        // 2. Provision "Doomed Test Corp" via Platform API & verify it appears in /platform/companies UI
        const createDoomed = await request.post(`${API_URL}/platform/tenants`, {
            headers: platHeaders,
            data: {
                companyName: "Doomed Test Corp",
                city: "Lahore",
                planTier: "Growth",
                monthlyFeePkr: 30000,
                billingCycle: "Monthly",
                subscriptionDays: 30,
                maxUsers: 15,
                maxSessionsPerUser: 3,
                aiMonthlyQuota: 200,
                enabledModules: ["crm", "quotations", "work_orders", "finance_arf", "ai_copilot"],
                adminFullName: "Doomed CEO",
                adminEmail: "ceo.doomed@fieldzenpro.test",
                adminPassword: TEST_PASS,
            },
        });
        expect(createDoomed.ok()).toBeTruthy();
        const doomedJson = await createDoomed.json();
        const doomedId: number = doomedJson.id;
        const doomedAdminId: string = doomedJson.adminUserId;

        await page.goto("/platform/companies");
        await expect(page.locator("body")).toContainText("Doomed Test Corp");

        // 3. Audited Read-Only Impersonation -> verify READ-ONLY banner & 403 mutation block
        const impRes = await request.post(`${API_URL}/platform/tenants/${doomedId}/impersonate`, {
            headers: platHeaders,
            data: {
                userId: doomedAdminId,
                reason: "E2E QA Read-Only Inspection",
                readOnly: true,
            },
        });
        expect(impRes.ok()).toBeTruthy();
        const impPayload = await impRes.json();

        // Verify write mutation with read-only impersonation JWT is blocked with 403 impersonation_readonly!
        const blockedWrite = await request.post(`${API_URL}/Customers`, {
            headers: { Authorization: `Bearer ${impPayload.token}` },
            data: { name: "Blocked Write Co", email: "blocked@test.local" },
        });
        expect(blockedWrite.status()).toBe(403);
        const blockedBody = await blockedWrite.json();
        expect(blockedBody.code).toBe("impersonation_readonly");

        // Inject impersonation session into browser tab and verify top READ-ONLY banner + End Support Session return
        await page.evaluate((payload) => {
            sessionStorage.setItem("token", payload.token);
            sessionStorage.setItem("fzp_impersonating", "1");
            sessionStorage.setItem("fzp_impersonation_readonly", "1");
            sessionStorage.setItem("fzp_impersonated_by", payload.impersonatedBy);
            sessionStorage.setItem("user", JSON.stringify(payload.user));
        }, impPayload);

        await page.goto("/dashboard");
        await expect(page.locator("body")).toContainText("READ-ONLY");
        await expect(page.locator("body")).toContainText("Audited Support Session");
        await page.getByRole("button", { name: /End Support Session/i }).click();
        await page.waitForURL("**/platform/companies", { timeout: 15_000 });

        // If doomedId happened to land on protected flagship ID 3 in this fresh DB, verify flagship deletion lock first and create Tenant #4 for purge!
        let purgeTargetId = doomedId;
        let purgeTargetName = "Doomed Test Corp";
        if (doomedId === 3) {
            const lockedDel = await request.post(`${API_URL}/platform/tenants/3/soft-delete`, {
                headers: platHeaders,
                data: { reason: "Verify flagship Tenant 3 lock" },
            });
            expect(lockedDel.status()).toBe(400);
            const lockedJson = await lockedDel.json();
            expect(lockedJson.error).toContain("Protected flagship tenant");

            const createPurgeable = await request.post(`${API_URL}/platform/tenants`, {
                headers: platHeaders,
                data: {
                    companyName: "Ephemeral Purge Corp",
                    city: "Islamabad",
                    planTier: "Starter",
                    monthlyFeePkr: 15000,
                    billingCycle: "Monthly",
                    subscriptionDays: 30,
                    maxUsers: 10,
                    maxSessionsPerUser: 2,
                    aiMonthlyQuota: 100,
                    enabledModules: ["crm", "quotations"],
                    adminFullName: "Ephemeral CEO",
                    adminEmail: "ceo.ephemeral@fieldzenpro.test",
                    adminPassword: TEST_PASS,
                },
            });
            expect(createPurgeable.ok()).toBeTruthy();
            const purgeableJson = await createPurgeable.json();
            purgeTargetId = purgeableJson.id;
            purgeTargetName = "Ephemeral Purge Corp";
        }

        // 4. Suspend -> Soft-Delete -> TOTP Permanent Purge
        const suspRes = await request.post(`${API_URL}/platform/tenants/${purgeTargetId}/suspend`, {
            headers: platHeaders,
            data: { reason: "QA Decommission" },
        });
        expect(suspRes.ok()).toBeTruthy();

        const softDelRes = await request.post(`${API_URL}/platform/tenants/${purgeTargetId}/soft-delete`, {
            headers: platHeaders,
            data: { reason: "QA Purge Preparation" },
        });
        expect(softDelRes.ok()).toBeTruthy();

        const liveTotp = generateTotp(cleanSecret);
        const purgeRes = await request.post(`${API_URL}/platform/tenants/${purgeTargetId}/purge`, {
            headers: platHeaders,
            data: {
                confirmCompanyName: purgeTargetName,
                totpCode: liveTotp,
            },
        });
        expect(purgeRes.ok()).toBeTruthy();

        // 5. Verify sibling company "Atlas Engineering Pakistan" is 100% unaffected after purge!
        const atlasQuotesCheck = await request.get(`${API_URL}/Quotation`, {
            headers: { Authorization: `Bearer ${atlasToken}` },
        });
        expect(atlasQuotesCheck.ok()).toBeTruthy();
        const atlasQuotesList = await atlasQuotesCheck.json();
        expect(atlasQuotesList.length).toBeGreaterThanOrEqual(2); // Initial quote + BOQ-generated draft quote!

        expect(pageErrors).toEqual([]);
    });

    test("6. United States Contractor Multi-Module Journey (US/USD), Orderful Subscription Assisted Activation & Zero-Leak Audit", async ({ page, request }) => {
        const pageErrors: string[] = [];
        const server500s: string[] = [];
        page.on("pageerror", (err) => pageErrors.push(err.message));
        page.on("response", (res) => {
            if (res.url().includes("/api/") && res.status() >= 500 && res.status() !== 503) {
                server500s.push(`${res.status()} ${res.url()}`);
            }
        });

        // Clear any prior sessionStorage/localStorage from Test 5 before starting fresh US signup
        await page.goto("/login");
        await page.evaluate(() => {
            sessionStorage.clear();
            localStorage.clear();
        });

        // 1. Register US Fire & HVAC company via real /signup UI selecting United States (US)
        await page.goto("/signup");
        await expect(page.getByRole("heading", { name: /Start with FzpERP/i })).toBeVisible();
        await page.locator("#signup-fullname").fill("Marcus Vance");
        await page.locator("#signup-company").fill("Lone Star Fire & HVAC LLC");
        await page.getByTestId("signup-country-select").selectOption("US");
        await page.locator("#signup-email").fill("ceo.lonestar@fieldzenpro.test");
        await page.locator("#signup-password").fill(TEST_PASS);
        await page.getByRole("button", { name: /Create Workspace/i }).click();

        await page.waitForURL("**/login", { timeout: 15_000 });
        await page.locator("#login-email").fill("ceo.lonestar@fieldzenpro.test");
        await page.locator("#login-password").fill(TEST_PASS);
        await page.getByRole("button", { name: /Sign In/i }).click();

        await page.waitForURL("**/dashboard", { timeout: 20_000 });
        await expect(page.locator("body")).toContainText("Lone Star Fire & HVAC LLC");

        const usToken = (await page.evaluate(() => sessionStorage.getItem("token"))) || "";
        expect(usToken.length).toBeGreaterThan(20);
        const usHeaders = { Authorization: `Bearer ${usToken}` };

        // Verify /api/company/me returns US + USD + America/Chicago
        const meRes = await request.get(`${API_URL}/company/me`, { headers: usHeaders });
        expect(meRes.ok()).toBeTruthy();
        const meJson = await meRes.json();
        expect(meJson.company.countryCode).toBe("US");
        expect(meJson.company.currency).toBe("USD");

        // 2. Seed US Client, NFPA Category, Catalog Product ($450) & USD Quotation (8.25% Sales Tax)
        const usCustRes = await request.post(`${API_URL}/Customers`, {
            headers: usHeaders,
            data: {
                name: "Dallas Logistics Park",
                companyName: "Dallas Logistics Park",
                email: "facilities@dallaslogistics.test",
                phone: "+1 214 555 0199",
                address: "1400 Stemmons Fwy, Dallas, TX",
                isProspect: false,
            },
        });
        expect(usCustRes.ok()).toBeTruthy();
        const usCust = await usCustRes.json();

        const usCatRes = await request.post(`${API_URL}/Categories`, {
            headers: usHeaders,
            data: { name: "NFPA 13 Fire Sprinkler", description: "UL/FM Riser & Valve Assemblies" },
        });
        expect(usCatRes.ok()).toBeTruthy();
        const usCat = await usCatRes.json();

        const usProdRes = await request.post(`${API_URL}/Product/create-manual`, {
            headers: usHeaders,
            multipart: {
                name: "UL/FM OS&Y Gate Valve 6-inch",
                categoryId: String(usCat.id),
                price: "450",
                brand: "Victaulic",
                itemCode: "VIC-OSY-6",
                description: "UL Listed / FM Approved 300 PSI Flanged OS&Y Gate Valve",
            },
        });
        expect(usProdRes.ok()).toBeTruthy();
        const usProd = await usProdRes.json();

        const usQuoteRes = await request.post(`${API_URL}/Quotation`, {
            headers: usHeaders,
            data: {
                customerId: usCust.id,
                currency: "USD",
                exchangeRate: 1,
                gstPercentage: 8.25,
                quoteMode: "Local",
                supplyColumnMode: "Both",
                projectCode: "NFPA",
                quoteHeadline: "Dallas Logistics Park Riser Upgrade",
                items: [
                    {
                        productId: usProd.id,
                        quantity: 4,
                        itemType: "Local",
                        finalPriceOverride: 450,
                        unit: "Nos",
                        referenceNumber: "1.1",
                    },
                ],
            },
        });
        expect(usQuoteRes.ok()).toBeTruthy();
        const usQuote = await usQuoteRes.json();

        // Verify live Excel & PDF export endpoints return valid binaries for US company
        const usExcelRes = await request.get(`${API_URL}/Quotation/${usQuote.id}/excel`, { headers: usHeaders });
        expect(usExcelRes.status()).toBe(200);
        const usExcelBuf = await usExcelRes.body();
        expect(usExcelBuf.subarray(0, 2).toString("ascii")).toBe("PK"); // XLSX ZIP magic header

        const usPdfRes = await request.get(`${API_URL}/Quotation/${usQuote.id}/pdf`, { headers: usHeaders });
        expect(usPdfRes.status()).toBe(200);
        const usPdfBuf = await usPdfRes.body();
        expect(usPdfBuf.subarray(0, 5).toString("ascii")).toBe("%PDF-");

        // 3. Visit ERP modules as US company & assert zero Pakistan-only currency/tax/ID leaks
        const pkOnlyTerms = ["CNIC", "PRA (Punjab)", "SRB (Sindh)", "BRA (Balochistan)", "NTN Number", "STRN Number", "EX-Pakistan"];

        for (const route of ["/dashboard", "/products", "/quotations", "/invoices", "/expenses", "/work-orders", "/project-documents"]) {
            await page.goto(route);
            await expect(page.locator("main")).toBeVisible();
            const fullBodyText = await page.locator("body").innerText();
            expect(fullBodyText, `Route ${route} leaked visible '*'`).not.toContain("*");
            const text = await page.locator("main").innerText();
            for (const forbidden of [...pkOnlyTerms, "PKR"]) {
                expect(text, `Route ${route} leaked "${forbidden}" for US company`).not.toContain(forbidden);
            }
        }

        // Verify /products and /quotations display USD formatting
        await page.goto("/products");
        await expect(page.locator("main")).toContainText("UL/FM OS&Y Gate Valve 6-inch");
        await expect(page.locator("main")).toContainText("450");

        await page.goto("/quotations");
        await expect(page.locator("main")).toContainText("Dallas Logistics Park");

        // Verify /quotations/new displays USD on Setup tab, zero legacy MTQ prefix, and Sales Tax & US state jurisdictions (Texas (TX)) on "3. Taxes & Terms" tab
        await page.goto("/quotations/new");
        await expect(page.locator("main")).toContainText("1. Client & Setup");
        await expect(page.locator("main")).toContainText("Exchange Rate (Foreign / List → USD)");
        expect(await page.locator("main").innerHTML()).not.toContain("MTQ-");

        await page.getByRole("button", { name: /3\. Taxes & Terms/i }).click();
        const quoteTaxesHtml = await page.locator("main").innerHTML();
        expect(quoteTaxesHtml).toContain("Sales Tax");
        expect(quoteTaxesHtml).toContain("Texas (TX)");
        for (const forbidden of pkOnlyTerms) {
            expect(quoteTaxesHtml).not.toContain(forbidden);
        }

        // Verify /hr/employees/new displays "Gov ID / SSN" instead of "CNIC"
        await page.goto("/hr/employees/new");
        await page.getByRole("button", { name: /Permanent Employee/i }).click();
        await expect(page.locator("main")).toContainText("Gov ID / SSN");
        const empFormText = await page.locator("main").innerText();
        expect(empFormText).not.toContain("CNIC");

        // Verify /settings/company displays EIN & United States
        await page.goto("/settings/company");
        await expect(page.locator("main")).toContainText("EIN");
        await expect(page.locator("main")).toContainText("Lone Star Fire & HVAC LLC");

        // 4. Verify Orderful /subscription/plans USD pricing ($299 / $599 / $1,199), zero legacy gradients, and Assisted Plan Activation modal
        await page.goto("/subscription/plans");
        await expect(page.getByTestId("plan-card-starter")).toContainText("$299");
        await expect(page.getByTestId("plan-card-growth")).toContainText("$599");
        await expect(page.getByTestId("plan-card-enterprise")).toContainText("$1,199");

        const plansHtml = await page.locator("main").innerHTML();
        expect(plansHtml).not.toContain("from-blue");
        expect(plansHtml).not.toContain("rounded-3xl");
        expect(plansHtml).not.toContain("PKR");

        await page.getByTestId("plan-activate-growth").click();
        const modal = page.getByTestId("activation-modal");
        await expect(modal).toBeVisible({ timeout: 10_000 });
        await expect(modal).toContainText("Assisted Plan Activation");
        await expect(modal).toContainText("ACH / Wire / Card");
        await expect(page.getByTestId("activation-reference")).toContainText("FZP-US-GROWTH");
        await page.getByTestId("activation-close").click();
        await expect(modal).toBeHidden();

        // 5. Open Zen* AI Copilot and verify US city starter prompt ("Dallas TX", zero "Lahore")
        await page.getByRole("button", { name: /Ask Zen/i }).first().click();
        await expect(page.locator("body")).toContainText("COMPANY COPILOT");
        await expect(page.locator("body")).toContainText("Dallas TX");
        expect(await page.locator("body").innerText()).not.toContain("Lahore");

        expect(pageErrors).toEqual([]);
        expect(server500s).toEqual([]);
    });

    test("7. Upgraded ERP Modules: Employee Directory (CEO 200 OK), Supply Quotations, Sales Invoices, Manage Cheques, Procurement Flow, Users & Roles, Estimator Pagination, User Audit Trails, and Offline Working Mode", async ({ page }) => {
        const pageErrors: string[] = [];
        const badResponses: string[] = [];
        page.on("pageerror", (err) => pageErrors.push(err.message));
        page.on("response", (res) => {
            if (res.url().includes("/api/") && (res.status() === 403 || res.status() >= 500) && res.status() !== 503) {
                badResponses.push(`${res.status()} ${res.url()}`);
            }
        });

        // Sign in as Atlas CEO
        await page.goto("/login");
        await page.locator("#login-email").fill("ceo.atlas@fieldzenpro.test");
        await page.locator("#login-password").fill(TEST_PASS);
        await page.getByRole("button", { name: /Sign In/i }).click();
        await page.waitForURL("**/dashboard", { timeout: 20_000 });

        // 1. My Clients & Visits crisp header card (no faded gradient) & BOQ Portal KPI cards
        await page.goto("/sales/my-dashboard");
        await expect(page.getByRole("heading", { name: /My Clients & Visits/i })).toBeVisible();
        await expect(page.getByRole("button", { name: /Add Client & Start Visit/i })).toBeVisible();

        await page.goto("/sales/boq-portal");
        await expect(page.getByRole("heading", { name: /BOQ \/ Drawings Portal/i })).toBeVisible();
        await expect(page.locator("main")).toContainText("Total Closed Leads");

        // 2. Employee Directory loads 200 OK for CEO (zero 403 / zero "Failed to load employees")
        await page.goto("/hr/employees");
        await expect(page.getByRole("heading", { name: /Employee Directory/i })).toBeVisible();
        await expect(page.locator("main")).toContainText("Total Personnel");
        expect(await page.locator("body").innerText()).not.toContain("Failed to load employees");

        // 3. Supply Quotations (New Form -> List KPIs + DataTable)
        await page.goto("/supply-quotations/new");
        await expect(page.getByRole("heading", { name: /New Supply Quotation/i })).toBeVisible();
        await page.getByPlaceholder(/Engro Polymer/i).fill("Engro Polymer & Chemicals");
        await page.getByPlaceholder(/Supply of Industrial/i).fill("Supply of Industrial Safety Breakers");
        await page.getByPlaceholder(/Item description/i).fill("3-Pole MCCB 250A Breaker");
        await page.getByRole("button", { name: /Save Quotation/i }).click();
        await page.waitForURL("**/supply-quotations", { timeout: 15_000 });
        await expect(page.locator("main")).toContainText("Total Supply Quotes");
        await expect(page.locator("main")).toContainText("Supply of Industrial Safety Breakers");

        // 4. Sales Invoices (New Form -> List KPIs + Tax Tabs)
        await page.goto("/sales-invoices/new");
        await expect(page.getByRole("heading", { name: /New Sales Invoice/i })).toBeVisible();
        await page.getByPlaceholder(/Engro Polymer/i).fill("Engro Polymer & Chemicals");
        await page.getByPlaceholder(/Item or service description/i).fill("Supply & Testing of Breakers");
        await page.getByRole("button", { name: /Save Invoice/i }).click();
        await page.waitForURL("**/sales-invoices", { timeout: 15_000 });
        await expect(page.locator("main")).toContainText("Total Sales Invoices");
        await expect(page.locator("main")).toContainText("Engro Polymer & Chemicals");

        // 5. Manage Cheques (Redesigned KPIs + Modal + Ledger Drill-Down)
        await page.goto("/accounts/manage-cheques");
        await expect(page.getByRole("heading", { name: /Manage Cheques/i })).toBeVisible();
        await expect(page.locator("main")).toContainText("Total Cheque Value");
        await page.getByRole("button", { name: /Add Cheque/i }).first().click();
        await page.getByPlaceholder("e.g. 00158597").fill("00158597");
        await page.getByPlaceholder("e.g. 300000").fill("300000");
        await page.getByPlaceholder(/Askari Bank/i).fill("Askari Bank Safoora");
        await page.getByRole("button", { name: /Create Cheque/i }).click();
        await expect(page.locator("main")).toContainText("00158597");

        // 6. Procurement Dashboard & Procurement Pending Approvals
        await page.goto("/procurement-flow/dashboard");
        await expect(page.getByRole("heading", { name: /Procurement Dashboard/i })).toBeVisible();
        await expect(page.locator("main")).toContainText("Total Requisitions");

        await page.goto("/procurement-flow/pending-approvals");
        await expect(page.getByRole("heading", { name: /Procurement Pending Approvals/i })).toBeVisible();
        await expect(page.locator("main")).toContainText("Pending Sign-Off");

        // 7. Users & Roles & Estimator Activity Pagination
        await page.goto("/users");
        await expect(page.getByRole("heading", { name: /Users & Roles/i })).toBeVisible();
        await expect(page.locator("main")).toContainText("Total User Accounts");
        await expect(page.locator("main")).toContainText("Bilal Ahmed");

        await page.goto("/dashboard/estimator-activity");
        await expect(page.getByRole("heading", { name: /Estimator Activity/i })).toBeVisible();
        await expect(page.locator("main")).toContainText("Assigned Quotes");

        // 8. Audit Trail & User Activity Logs (Unlocked, Paginated, Precise User Activity)
        await page.goto("/audit-logs");
        await expect(page.getByRole("heading", { name: /Audit Trail & User Activity Logs/i })).toBeVisible();
        await expect(page.locator("main")).toContainText("Bilal Ahmed");
        await expect(page.locator("main")).toContainText("Cheque");

        // 9. Offline Working Mode: Cached viewing + Offline Save Queue + Auto-Sync on Reconnect
        await page.goto("/accounts/manage-cheques");
        await expect(page.locator("main")).toContainText("00158597");

        const offlineBtn = page.getByRole("button", { name: /Offline Ready/i });
        await offlineBtn.click();
        await expect(page.getByRole("button", { name: /Offline Mode/i })).toBeVisible();

        // Navigate offline to Supply Quotations and back — served instantaneously from local device cache
        await page.goto("/supply-quotations");
        await expect(page.locator("main")).toContainText("Supply of Industrial Safety Breakers");
        await page.goto("/accounts/manage-cheques");
        await expect(page.locator("main")).toContainText("00158597");

        // Create a cheque while offline — queued on device
        await page.getByRole("button", { name: /Add Cheque/i }).first().click();
        await page.getByPlaceholder("e.g. 00158597").fill("00999111");
        await page.getByPlaceholder("e.g. 300000").fill("150000");
        await page.getByPlaceholder(/Askari Bank/i).fill("UBL Offline Branch");
        await page.getByRole("button", { name: /Create Cheque/i }).click();
        await expect(page.getByRole("button", { name: /Offline Mode \(1 saved\)/i })).toBeVisible();

        // Reconnect and auto-sync queued cheque to live backend
        await page.getByRole("button", { name: /Offline Mode \(1 saved\)/i }).click();
        await expect(page.getByRole("button", { name: /Offline Ready/i })).toBeVisible({ timeout: 15_000 });
        await page.reload();
        await expect(page.locator("main")).toContainText("00999111");

        expect(pageErrors).toEqual([]);
        expect(badResponses).toEqual([]);
    });
});
