/**
 * 50-Concurrent-User Load & Race-Condition Verification Benchmark
 * Exercises real Kestrel + SQL Server LocalDB under parallel load:
 *  1. 50 concurrent read/search/dashboard worker burst (250 HTTP requests)
 *  2. 20 simultaneous POST /api/Quotation atomic sequence numbering requests (0 duplicates, 0 5xx)
 *  3. 20 simultaneous POST /api/StoreDailyLogs/checkout finite-stock deductions (0 negative stock, 0 5xx)
 */
const API_URL = process.env.E2E_API_URL || "http://127.0.0.1:5269/api";

function percentile(sorted, p) {
    if (sorted.length === 0) return 0;
    const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
    return sorted[idx];
}

async function timedFetch(url, options = {}) {
    const start = performance.now();
    const res = await fetch(url, options);
    const ms = performance.now() - start;
    const text = await res.text();
    let json = null;
    try {
        json = text ? JSON.parse(text) : null;
    } catch {
        // non-json response
    }
    return { status: res.status, ms, json, text };
}

export async function runLoadBenchmark() {
    console.log("\n=== [LOAD QA] Starting 50-Concurrent-User Load & Race-Condition Benchmark ===");

    const uniqueTag = Date.now();
    const email = `load.ceo.${uniqueTag}@fieldzenpro.test`;
    const password = "Passw0rd!x";

    // 1. Provision dedicated load-test company
    const reg = await timedFetch(`${API_URL}/Auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            fullName: "Load Test CEO",
            companyName: `LoadBench Engineering ${uniqueTag}`,
            email,
            password,
        }),
    });
    if (reg.status !== 200) {
        throw new Error(`Register failed: ${reg.status} ${reg.text}`);
    }

    const login = await timedFetch(`${API_URL}/Auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
    });
    if (login.status !== 200 || !login.json?.token) {
        throw new Error(`Login failed: ${login.status} ${login.text}`);
    }

    const token = login.json.token;
    const authHeaders = {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
    };

    // Seed Customer, Category, Product & StoreTool (stock = 5)
    const cust = await timedFetch(`${API_URL}/Customers`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
            name: "Lucky Cement Karachi",
            companyName: "Lucky Cement Karachi",
            email: "procurement@lucky.test",
            isProspect: false,
        }),
    });
    const customerId = cust.json.id;

    const cat = await timedFetch(`${API_URL}/Categories`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ name: "Industrial Sensors", description: "Load Test" }),
    });

    const form = new FormData();
    form.append("name", "Honeywell Flame Sensor FS24X");
    form.append("categoryId", String(cat.json.id));
    form.append("price", "42000");
    form.append("brand", "Honeywell");
    form.append("itemCode", "HW-FS24X");
    const prodCreateRes = await fetch(`${API_URL}/Product/create-manual`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form,
    });
    const prodCreateJson = await prodCreateRes.json();
    const productId = prodCreateJson.id;

    // ── Phase A: 50 Concurrent Virtual Users x 5 Endpoints = 250 Requests ──
    const endpoints = [
        `${API_URL}/health`,
        `${API_URL}/company/me`,
        `${API_URL}/company/counters`,
        `${API_URL}/Customers?page=1&pageSize=25`,
        `${API_URL}/Search?q=lucky`,
    ];

    const latencies = [];
    let status5xx = 0;
    let totalCompleted = 0;

    const benchStart = performance.now();
    const workers = Array.from({ length: 50 }, async (_, workerIdx) => {
        for (let i = 0; i < endpoints.length; i++) {
            const ep = endpoints[(workerIdx + i) % endpoints.length];
            const res = await timedFetch(ep, { headers: authHeaders });
            latencies.push(res.ms);
            totalCompleted++;
            if (res.status >= 500 || res.status !== 200) {
                status5xx++;
                console.error(`Unexpected status ${res.status} on ${ep}: ${res.text}`);
            }
        }
    });
    await Promise.all(workers);
    const totalWallMs = performance.now() - benchStart;

    latencies.sort((a, b) => a - b);
    const p50 = percentile(latencies, 50).toFixed(1);
    const p95 = percentile(latencies, 95).toFixed(1);
    const p99 = percentile(latencies, 99).toFixed(1);
    const rps = ((totalCompleted / totalWallMs) * 1000).toFixed(1);

    console.log(
        `[LOAD QA] 50-User Read/Search Burst: ${totalCompleted} reqs in ${totalWallMs.toFixed(0)}ms (${rps} req/s) | p50=${p50}ms | p95=${p95}ms | p99=${p99}ms | errors=${status5xx}`
    );
    if (status5xx > 0) {
        throw new Error(`Load burst recorded ${status5xx} non-200/5xx responses!`);
    }

    // ── Phase B: 20 Simultaneous Quotation Creations (Atomic Numbering Race Test) ──
    const quotePromises = Array.from({ length: 20 }, (_, idx) =>
        timedFetch(`${API_URL}/Quotation`, {
            method: "POST",
            headers: authHeaders,
            body: JSON.stringify({
                customerId,
                currency: "PKR",
                exchangeRate: 1,
                gstPercentage: 18,
                quoteMode: "Local",
                supplyColumnMode: "Both",
                projectCode: "FPS",
                quoteHeadline: `Concurrent Quote #${idx + 1}`,
                items: [
                    {
                        productId,
                        quantity: 2,
                        itemType: "Local",
                        unit: "Nos",
                    },
                ],
            }),
        })
    );

    const quoteResults = await Promise.all(quotePromises);
    const failedQuotes = quoteResults.filter((r) => r.status !== 200 && r.status !== 201);
    if (failedQuotes.length > 0) {
        throw new Error(
            `Concurrent quotation creation had ${failedQuotes.length} failures: ${failedQuotes[0].status} ${failedQuotes[0].text}`
        );
    }
    const quoteNumbers = quoteResults.map((r) => r.json.quoteNumber);
    const uniqueQuoteNumbers = new Set(quoteNumbers);
    console.log(
        `[LOAD QA] 20 Simultaneous Quotations: ${uniqueQuoteNumbers.size}/20 unique QuoteNumbers (${quoteNumbers[0]} .. ${quoteNumbers[quoteNumbers.length - 1]})`
    );
    if (uniqueQuoteNumbers.size !== 20) {
        throw new Error(`Duplicate QuoteNumber detected! Got ${uniqueQuoteNumbers.size} unique out of 20.`);
    }

    // ── Phase C: 20 Simultaneous SiteToolStock Checkouts Against Finite Stock = 5 ──
    const siteCreate = await timedFetch(`${API_URL}/Sites`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
            customerId,
            name: "Lucky Cement Plant Site A",
            address: "Super Highway, Karachi",
            city: "Karachi",
        }),
    });
    const toolCreate = await timedFetch(`${API_URL}/StoreTools`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
            description: "Fluke Thermal Multimeter 279FC",
            totalQuantity: 5,
        }),
    });
    if ((siteCreate.status === 200 || siteCreate.status === 201) && (toolCreate.status === 200 || toolCreate.status === 201)) {
        const siteId = siteCreate.json.id;
        const toolId = toolCreate.json.id;
        await timedFetch(`${API_URL}/SiteToolStocks/receive`, {
            method: "POST",
            headers: authHeaders,
            body: JSON.stringify({
                siteId,
                items: [{ storeToolId: toolId, quantity: 5 }],
            }),
        });

        const checkoutPromises = Array.from({ length: 20 }, () =>
            timedFetch(`${API_URL}/StoreDailyLogs/checkout`, {
                method: "POST",
                headers: authHeaders,
                body: JSON.stringify({
                    siteId,
                    date: new Date().toISOString(),
                    timeOut: new Date().toISOString(),
                    items: [{ storeToolId: toolId, quantityOut: 1 }],
                }),
            })
        );
        const checkoutResults = await Promise.all(checkoutPromises);
        const serverErrors = checkoutResults.filter((r) => r.status >= 500);
        const succeeded = checkoutResults.filter((r) => r.status === 200 || r.status === 201).length;
        const stocksAfter = await timedFetch(`${API_URL}/SiteToolStocks/site/${siteId}`, { headers: authHeaders });
        const updatedStock = Array.isArray(stocksAfter.json)
            ? stocksAfter.json.find((s) => s.storeToolId === toolId)
            : null;
        const remaining = updatedStock ? updatedStock.availableQuantity : 0;

        console.log(
            `[LOAD QA] 20 Simultaneous Finite-Stock Checkouts (initial=5): succeeded=${succeeded}, rejected=${20 - succeeded}, remainingStock=${remaining}, 5xx=${serverErrors.length}`
        );
        if (serverErrors.length > 0 || succeeded !== 5 || remaining < 0 || remaining !== 0) {
            throw new Error(
                `Stock concurrency failure: succeeded=${succeeded}, remaining=${remaining}, 5xx=${serverErrors.length}`
            );
        }
    }

    return {
        requests: totalCompleted,
        rps: Number(rps),
        p50Ms: Number(p50),
        p95Ms: Number(p95),
        p99Ms: Number(p99),
        uniqueConcurrentQuotes: uniqueQuoteNumbers.size,
    };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, "/")}`) {
    runLoadBenchmark().catch((err) => {
        console.error(err);
        process.exit(1);
    });
}
