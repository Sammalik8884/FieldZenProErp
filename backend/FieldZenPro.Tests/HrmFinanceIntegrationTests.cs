using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using FieldZenPro.Domain.Entities;
using FieldZenPro.Domain.Entities.Finance;
using FieldZenPro.Infrastructure.Persistence;
using Xunit;

namespace FieldZenPro.Tests;

/// <summary>
/// Enterprise HRM -> ERP finance bridge: signed inbound webhook, balanced double-entry vouchers, native Accounts
/// Payable (ARF) / Expense / Payslip posting, idempotency, disbursement reconciliation and strict tenant isolation.
/// </summary>
[Collection("api")]
public class HrmFinanceIntegrationTests
{
    private const string Secret = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    private readonly FzpFactory _f;

    public HrmFinanceIntegrationTests(FzpFactory factory) => _f = factory;

    // ── helpers ────────────────────────────────────────────────────────────────
    private async Task SeedConnectionAsync(int tenantId, int hrmCompanyId)
    {
        using var scope = _f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        db.HrmTenantConnections.Add(new HrmTenantConnection
        {
            TenantId = tenantId, ProductKey = "mytecherp", HrmApiBaseUrl = "http://127.0.0.1:9", HrmFrontendUrl = "http://localhost:5174",
            HrmCompanyId = hrmCompanyId, HrmCompanyName = "HRM Co " + hrmCompanyId, SharedSecret = Secret, IsConnected = true,
            AutoCreateDisbursementArf = true, AutoSyncExpensesAndPayslips = true, ConnectedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();
    }

    private static string Sign(string timestamp, string body)
    {
        using var h = new HMACSHA256(Encoding.UTF8.GetBytes(Secret));
        return Convert.ToHexString(h.ComputeHash(Encoding.UTF8.GetBytes($"{timestamp}.{body}"))).ToLowerInvariant();
    }

    private async Task<(HttpResponseMessage Response, JsonElement Body)> PostWebhookAsync(
        HttpClient client, int tenantId, int hrmCompanyId, object payload,
        string? signatureOverride = null, long? timestampOverride = null, bool omitHeaders = false)
    {
        var raw = JsonSerializer.Serialize(payload);
        var ts = (timestampOverride ?? DateTimeOffset.UtcNow.ToUnixTimeSeconds()).ToString();
        using var req = new HttpRequestMessage(HttpMethod.Post, "/api/hrm-integration/inbound-webhook")
        {
            Content = new StringContent(raw, Encoding.UTF8, "application/json")
        };
        if (!omitHeaders)
        {
            req.Headers.Add("X-Hrm-Product", "mytecherp");
            req.Headers.Add("X-Hrm-External-TenantId", tenantId.ToString());
            req.Headers.Add("X-Hrm-CompanyId", hrmCompanyId.ToString());
            req.Headers.Add("X-Hrm-Timestamp", ts);
            req.Headers.Add("X-Hrm-Signature", signatureOverride ?? Sign(ts, raw));
        }
        var resp = await client.SendAsync(req);
        var text = await resp.Content.ReadAsStringAsync();
        JsonElement body = default;
        try { if (!string.IsNullOrWhiteSpace(text)) body = JsonDocument.Parse(text).RootElement.Clone(); } catch (JsonException) { }
        return (resp, body);
    }

    private async Task<string> LoginAsync(HttpClient client, string email)
    {
        var (resp, body) = await _f.PostJsonAsync(client, "/api/Auth/login", new { email, password = FzpFactory.TestPassword });
        Assert.True(resp.IsSuccessStatusCode, "login failed: " + body);
        return body.Str("token");
    }

    private static object PayrollEvent(int hrmCompanyId, string key, int year, int month) => new
    {
        idempotencyKey = key, eventType = "PAYROLL_RUN_FINALIZED", hrmCompanyId, hrmSourceEntityId = 11, referenceCode = $"PR-{year}-{month:00}",
        periodYear = year, periodMonth = month, currency = "PKR", summary = "Payroll finalized for 2 employees", employeeCount = 2,
        grossAmount = 250000m, netPayableAmount = 215000m, statutoryLiabilitiesAmount = 5700m, recoveriesAmount = 25000m,
        totals = new
        {
            basic = 200000m, allowances = 40000m, overtime = 10000m, gross = 250000m, net = 215000m,
            eobiEmployee = 740m, eobiEmployer = 3700m, sessi = 1260m, fundsEmployee = 5000m, fundsEmployer = 5000m,
            loanDeduction = 10000m, advanceDeduction = 15000m, otherDeductions = 3000m
        },
        departments = new[]
        {
            new { name = "Operations", employeeCount = 1, gross = 150000m, net = 130000m },
            new { name = "Finance", employeeCount = 1, gross = 100000m, net = 85000m }
        },
        employees = new[]
        {
            new { employeeCode = "E-1", name = "Ali Raza", email = "ali@example.test", department = "Operations", basic = 120000m, allowances = 25000m, overtime = 5000m, gross = 150000m, net = 130000m },
            new { employeeCode = "E-2", name = "Sara Khan", email = "sara@example.test", department = "Finance", basic = 80000m, allowances = 15000m, overtime = 5000m, gross = 100000m, net = 85000m }
        }
    };

    private static object EmployeeEvent(int hrmCompanyId, string key, string type, string refCode, decimal amount, object extra) => new
    {
        idempotencyKey = key, eventType = type, hrmCompanyId, hrmSourceEntityId = 21, referenceCode = refCode, currency = "PKR",
        summary = refCode, grossAmount = amount, netPayableAmount = amount, notes = "test",
        employee = new { employeeCode = "E-1", name = "Ali Raza", email = "ali@example.test", department = "Operations", bankDetails = "HBL 0011-2233" },
        extra
    };

    // ── 1. authentication of the inbound webhook ─────────────────────────────
    [Fact]
    public async Task InboundWebhook_RejectsUnsignedOrTamperedRequests()
    {
        var tenant = await _f.CreateTenantAsync("HRM Auth Tenant");
        const int hrmCompany = 501;
        await SeedConnectionAsync(tenant, hrmCompany);
        var client = _f.CreateClient();
        var evt = PayrollEvent(hrmCompany, "auth-test-" + Guid.NewGuid().ToString("N"), 2026, 11);

        var (noHeaders, _) = await PostWebhookAsync(client, tenant, hrmCompany, evt, omitHeaders: true);
        Assert.Equal(HttpStatusCode.Unauthorized, noHeaders.StatusCode);

        var (badSig, _) = await PostWebhookAsync(client, tenant, hrmCompany, evt, signatureOverride: new string('a', 64));
        Assert.Equal(HttpStatusCode.Unauthorized, badSig.StatusCode);

        var stale = DateTimeOffset.UtcNow.AddHours(-2).ToUnixTimeSeconds();
        var (expired, _) = await PostWebhookAsync(client, tenant, hrmCompany, evt, timestampOverride: stale);
        Assert.Equal(HttpStatusCode.Unauthorized, expired.StatusCode);

        // Correctly signed, but the payload claims a different HRM company than the connection.
        var wrongCompany = PayrollEvent(hrmCompany + 1, "auth-test-" + Guid.NewGuid().ToString("N"), 2026, 11);
        var (mismatch, _) = await PostWebhookAsync(client, tenant, hrmCompany, wrongCompany);
        Assert.Equal(HttpStatusCode.Unauthorized, mismatch.StatusCode);

        // Another tenant id with this company's secret must not resolve either.
        var otherTenant = await _f.CreateTenantAsync("HRM Auth Other Tenant");
        var (foreign, _) = await PostWebhookAsync(client, otherTenant, hrmCompany, evt);
        Assert.Equal(HttpStatusCode.Unauthorized, foreign.StatusCode);

        // Nothing may have been posted by any rejected call.
        using var scope = _f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        Assert.Equal(0, await db.HrmFinancialVouchers.IgnoreQueryFilters().CountAsync(v => v.TenantId == tenant || v.TenantId == otherTenant));
    }

    // ── 2. all four finance flows post balanced vouchers, idempotently ───────
    [Fact]
    public async Task InboundWebhook_PostsBalancedVouchers_ForAllFourFlows_AndIsIdempotent()
    {
        var tenant = await _f.CreateTenantAsync("HRM Finance Tenant A");
        const int hrmCompany = 601;
        await SeedConnectionAsync(tenant, hrmCompany);
        var ceoEmail = FzpFactory.UniqueEmail("ceo");
        await _f.CreateUserAsync(tenant, ceoEmail, role: "CEO");
        var client = _f.CreateClient();

        var now = DateTime.UtcNow;
        var payrollKey = "pr-" + Guid.NewGuid().ToString("N");
        var payroll = PayrollEvent(hrmCompany, payrollKey, now.Year, now.Month);

        var (r1, b1) = await PostWebhookAsync(client, tenant, hrmCompany, payroll);
        Assert.True(r1.IsSuccessStatusCode, "payroll: " + b1);
        Assert.False(b1.Bool("alreadyPosted"));
        Assert.StartsWith("JV-HRM-", b1.Str("voucherNumber"));
        Assert.False(string.IsNullOrEmpty(b1.Str("arfNumber")));

        var (r2, b2) = await PostWebhookAsync(client, tenant, hrmCompany,
            EmployeeEvent(hrmCompany, "adv-" + Guid.NewGuid().ToString("N"), "ADVANCE_APPROVED", "ADV-1", 25000m, new { }));
        Assert.True(r2.IsSuccessStatusCode, "advance: " + b2);

        var (r3, b3) = await PostWebhookAsync(client, tenant, hrmCompany,
            EmployeeEvent(hrmCompany, "loan-" + Guid.NewGuid().ToString("N"), "LOAN_ISSUED", "LN-1", 120000m, new { }));
        Assert.True(r3.IsSuccessStatusCode, "loan: " + b3);

        var settlement = new
        {
            idempotencyKey = "stl-" + Guid.NewGuid().ToString("N"), eventType = "SETTLEMENT_FINALIZED", hrmCompanyId = hrmCompany, hrmSourceEntityId = 31,
            referenceCode = "STL-1", currency = "PKR", summary = "Final settlement", grossAmount = 220000m, netPayableAmount = 185000m,
            gratuity = 150000m, leaveEncashment = 30000m, pendingSalary = 40000m, outstandingLoan = 20000m, advanceRecovery = 10000m, otherDeductions = 5000m,
            employee = new { employeeCode = "E-1", name = "Ali Raza", email = "ali@example.test", department = "Operations", bankDetails = "HBL 0011-2233" }
        };
        var (r4, b4) = await PostWebhookAsync(client, tenant, hrmCompany, settlement);
        Assert.True(r4.IsSuccessStatusCode, "settlement: " + b4);

        // Replaying the exact same event must not duplicate anything.
        var (rReplay, bReplay) = await PostWebhookAsync(client, tenant, hrmCompany, payroll);
        Assert.True(rReplay.IsSuccessStatusCode);
        Assert.True(bReplay.Bool("alreadyPosted"));
        Assert.Equal(b1.Str("voucherNumber"), bReplay.Str("voucherNumber"));

        var token = await LoginAsync(client, ceoEmail);
        var (sResp, status) = await _f.GetJsonAsync(client, "/api/hrm-integration/status", token);
        Assert.True(sResp.IsSuccessStatusCode, "status: " + status);
        Assert.True(status.Bool("isConnected"));
        Assert.Equal(4, status.GetProperty("summary").GetProperty("voucherCount").GetInt32());
        var vouchers = status.GetProperty("vouchers").EnumerateArray().ToList();
        Assert.Equal(4, vouchers.Count);
        foreach (var v in vouchers)
        {
            Assert.True(v.Bool("isBalanced"), "unbalanced voucher " + v.Str("voucherNumber"));
            Assert.Equal(v.GetProperty("totalDebit").GetDecimal(), v.GetProperty("totalCredit").GetDecimal());
            Assert.True(v.GetProperty("totalDebit").GetDecimal() > 0m);
            Assert.False(string.IsNullOrEmpty(v.Str("linkedArfNumber")));
            Assert.Equal("PostedPendingDisbursement", v.Str("paymentStatus"));
        }

        using (var scope = _f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            Assert.Equal(4, await db.HrmFinancialVouchers.IgnoreQueryFilters().CountAsync(v => v.TenantId == tenant));
            var arfs = await db.AmountRequestForms.IgnoreQueryFilters().Where(a => a.TenantId == tenant).ToListAsync();
            Assert.Equal(4, arfs.Count);
            Assert.All(arfs, a => Assert.Equal("PendingAccounts", a.Status));
            // Payroll: exactly one auto-accepted expense with one item per department.
            var expenses = await db.Expenses.IgnoreQueryFilters().Include(e => e.Items).Where(e => e.TenantId == tenant).ToListAsync();
            Assert.Single(expenses);
            Assert.Equal(2, expenses[0].Items.Count);
            Assert.Equal(215000m, expenses[0].Items.Sum(i => i.Amount));
            Assert.Equal(2, await db.Payslips.IgnoreQueryFilters().CountAsync(p => p.TenantId == tenant));
        }

        // Executive dashboard now reflects the HRM payroll (net labour cost for the period).
        var adminToken = token; // Roles.Admin == "CEO"
        var start = new DateTime(now.Year, now.Month, 1).ToString("yyyy-MM-dd");
        var end = new DateTime(now.Year, now.Month, 1).AddMonths(1).AddDays(1).ToString("yyyy-MM-dd");
        var (dResp, dash) = await _f.GetJsonAsync(client, $"/api/Dashboard/metrics?startDate={start}&endDate={end}", adminToken);
        Assert.True(dResp.IsSuccessStatusCode, "dashboard: " + dash);
        Assert.True(dash.GetProperty("netLaborCostThisMonth").GetDecimal() >= 215000m);
    }

    // ── 3. disbursement reconciliation + strict tenant isolation ─────────────
    [Fact]
    public async Task Disbursement_ReleasesLinkedArf_AndEnforcesStrictTenantIsolation()
    {
        var tenantA = await _f.CreateTenantAsync("HRM Finance Tenant B1");
        var tenantB = await _f.CreateTenantAsync("HRM Finance Tenant B2");
        const int hrmCompany = 701;
        await SeedConnectionAsync(tenantA, hrmCompany);
        var emailA = FzpFactory.UniqueEmail("a"); var emailB = FzpFactory.UniqueEmail("b");
        await _f.CreateUserAsync(tenantA, emailA, role: "CEO");
        await _f.CreateUserAsync(tenantB, emailB, role: "CEO");
        var client = _f.CreateClient();

        var now = DateTime.UtcNow;
        var (rp, bp) = await PostWebhookAsync(client, tenantA, hrmCompany, PayrollEvent(hrmCompany, "pr-" + Guid.NewGuid().ToString("N"), now.Year, now.Month));
        Assert.True(rp.IsSuccessStatusCode, "payroll: " + bp);

        var tokenA = await LoginAsync(client, emailA);
        var tokenB = await LoginAsync(client, emailB);

        var (_, statusA) = await _f.GetJsonAsync(client, "/api/hrm-integration/status", tokenA);
        var voucherId = statusA.GetProperty("vouchers")[0].GetProperty("id").GetInt32();
        var arfId = statusA.GetProperty("vouchers")[0].GetProperty("linkedAmountRequestFormId").GetInt32();

        // Tenant B sees nothing of tenant A and cannot touch its voucher.
        var (sbResp, statusB) = await _f.GetJsonAsync(client, "/api/hrm-integration/status", tokenB);
        Assert.True(sbResp.IsSuccessStatusCode, "status B: " + statusB);
        Assert.False(statusB.Bool("isConnected"));
        Assert.Equal(0, statusB.GetProperty("vouchers").GetArrayLength());
        var (denied, _) = await _f.PostJsonAsync(client, $"/api/hrm-integration/vouchers/{voucherId}/disburse",
            new { modeOfPayment = "Transfer", bankReference = "HACK-1" }, tokenB);
        Assert.Equal(HttpStatusCode.NotFound, denied.StatusCode);

        // Tenant A disburses -> ARF released, voucher reconciled with the bank reference.
        var (okResp, ok) = await _f.PostJsonAsync(client, $"/api/hrm-integration/vouchers/{voucherId}/disburse",
            new { modeOfPayment = "Transfer", bankReference = "BANK-REF-7788" }, tokenA);
        Assert.True(okResp.IsSuccessStatusCode, "disburse: " + ok);
        Assert.Equal("DisbursedAndReconciled", ok.Str("paymentStatus"));
        Assert.Contains("BANK-REF-7788", ok.Str("paymentReference"));
        Assert.Equal(215000m, ok.GetProperty("disbursedAmount").GetDecimal());

        using (var scope = _f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var arf = await db.AmountRequestForms.IgnoreQueryFilters().FirstAsync(a => a.Id == arfId);
            Assert.Equal("Released", arf.Status);
            Assert.Equal(215000m, arf.AccountsReleasedAmount);
        }

        // A second attempt must be rejected (already fully disbursed).
        var (again, _) = await _f.PostJsonAsync(client, $"/api/hrm-integration/vouchers/{voucherId}/disburse",
            new { modeOfPayment = "Transfer", bankReference = "DOUBLE-PAY" }, tokenA);
        Assert.Equal(HttpStatusCode.BadRequest, again.StatusCode);
    }
}
