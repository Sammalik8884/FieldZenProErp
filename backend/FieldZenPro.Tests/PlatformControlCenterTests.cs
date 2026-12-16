using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;
using System.Threading.Tasks;
using FieldZenPro.Domain.Entities;
using FieldZenPro.Domain.Entities.CRM;
using FieldZenPro.Domain.Entities.Finance;
using FieldZenPro.Domain.Entities.sales;
using FieldZenPro.Domain.Enums;
using FieldZenPro.Domain.Quotations;
using FieldZenPro.Infrastructure.Persistence;
using FieldZenPro.Infrastructure.Services;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace FieldZenPro.Tests;

[Collection("api")]
public class PlatformControlCenterTests
{
    private readonly FzpFactory _f;
    private readonly HttpClient _client;

    public PlatformControlCenterTests(FzpFactory factory)
    {
        _f = factory;
        _client = factory.CreateClient();
    }

    private async Task EnsureOwnerAppUserExistsAsync()
    {
        using var scope = _f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var exists = await db.Users.AnyAsync(u => u.Email == FzpFactory.PlatformOwnerEmail && u.IsActive);
        if (exists) return;

        var hqTenantId = await _f.CreateTenantAsync("FieldZenPro HQ");
        await _f.CreateUserAsync(hqTenantId, FzpFactory.PlatformOwnerEmail);
    }

    private async Task<(string PlatformToken, string SecretBase32)> AuthenticatePlatformOwnerAsync()
    {
        await EnsureOwnerAppUserExistsAsync();

        var (loginResp, loginBody) = await _f.PostJsonAsync(_client, "/api/platform/auth/login", new
        {
            email = FzpFactory.PlatformOwnerEmail,
            password = FzpFactory.TestPassword
        });
        Assert.Equal(HttpStatusCode.OK, loginResp.StatusCode);

        var status = loginBody.Str("status");
        if (status == "enroll_totp")
        {
            var secret = loginBody.Str("secretBase32");
            var enrollToken = loginBody.Str("enrollmentToken");
            var code = TotpHelper.GenerateCode(secret);

            var (confirmResp, confirmBody) = await _f.PostJsonAsync(_client, "/api/platform/auth/confirm-totp", new
            {
                enrollmentToken = enrollToken,
                code
            });
            Assert.Equal(HttpStatusCode.OK, confirmResp.StatusCode);
            return (confirmBody.Str("token"), secret);
        }
        else
        {
            Assert.Equal("require_totp", status);
            var challengeToken = loginBody.Str("challengeToken");
            var secret = await ReadStoredOwnerTotpSecretAsync();
            var code = TotpHelper.GenerateCode(secret);

            var (verifyResp, verifyBody) = await _f.PostJsonAsync(_client, "/api/platform/auth/verify-totp", new
            {
                challengeToken,
                code
            });
            Assert.Equal(HttpStatusCode.OK, verifyResp.StatusCode);
            return (verifyBody.Str("token"), secret);
        }
    }

    private async Task<string> ReadStoredOwnerTotpSecretAsync()
    {
        using var scope = _f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var dp = scope.ServiceProvider.GetRequiredService<IDataProtectionProvider>();
        var protector = dp.CreateProtector(FieldZenPro.Api.Controllers.PlatformAuthController.TotpProtectorPurpose);
        var upper = FzpFactory.PlatformOwnerEmail.ToUpperInvariant();
        var sec = await db.PlatformAdminSecurities.AsNoTracking().FirstAsync(s => s.Email == upper);
        return protector.Unprotect(sec.ProtectedTotpSecret);
    }

    private async Task<string> LoginTenantUserAsync(string email, string password = FzpFactory.TestPassword)
    {
        var (resp, body) = await _f.PostJsonAsync(_client, "/api/Auth/login", new { email, password });
        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        return body.Str("token");
    }

    private async Task<HttpResponseMessage> SendJsonAsync(HttpMethod method, string url, object? payload, string bearer)
    {
        using var req = new HttpRequestMessage(method, url);
        req.Headers.Authorization = new("Bearer", bearer);
        if (payload != null) req.Content = JsonContent.Create(payload);
        return await _client.SendAsync(req);
    }

    [Fact]
    public async Task Non_owner_cannot_login_to_platform_and_regular_tenant_jwt_gets_403_on_platform_routes()
    {
        var tenantId = await _f.CreateTenantAsync("Regular Tenant Co");
        var ceoEmail = FzpFactory.UniqueEmail("regularceo");
        await _f.CreateUserAsync(tenantId, ceoEmail, role: "CEO");

        // Non-owner with valid password cannot log into /api/platform/auth/login
        var (platLoginResp, platLoginBody) = await _f.PostJsonAsync(_client, "/api/platform/auth/login", new
        {
            email = ceoEmail,
            password = FzpFactory.TestPassword
        });
        Assert.Equal(HttpStatusCode.Unauthorized, platLoginResp.StatusCode);
        Assert.Equal("invalid_credentials", platLoginBody.Str("code"));

        // Regular tenant CEO JWT cannot call /api/platform/overview
        var tenantJwt = await LoginTenantUserAsync(ceoEmail);
        var (overviewResp, _) = await _f.GetJsonAsync(_client, "/api/platform/overview", tenantJwt);
        Assert.Equal(HttpStatusCode.Forbidden, overviewResp.StatusCode);

        var (tenantsResp, _) = await _f.GetJsonAsync(_client, "/api/platform/tenants", tenantJwt);
        Assert.Equal(HttpStatusCode.Forbidden, tenantsResp.StatusCode);
    }

    [Fact]
    public async Task Full_totp_enrollment_verify_totp_recovery_code_and_platform_token_scope_isolation()
    {
        await EnsureOwnerAppUserExistsAsync();

        // Reset any prior TOTP record for deterministic enrollment flow test
        using (var scope = _f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var upper = FzpFactory.PlatformOwnerEmail.ToUpperInvariant();
            await db.PlatformAdminSecurities.Where(s => s.Email == upper).ExecuteDeleteAsync();
        }

        // Wrong password -> 401
        var (badPwResp, _) = await _f.PostJsonAsync(_client, "/api/platform/auth/login", new
        {
            email = FzpFactory.PlatformOwnerEmail,
            password = "WrongPassword123!"
        });
        Assert.Equal(HttpStatusCode.Unauthorized, badPwResp.StatusCode);

        // Step 1: Login triggers TOTP enrollment
        var (enrollResp, enrollBody) = await _f.PostJsonAsync(_client, "/api/platform/auth/login", new
        {
            email = FzpFactory.PlatformOwnerEmail,
            password = FzpFactory.TestPassword
        });
        Assert.Equal(HttpStatusCode.OK, enrollResp.StatusCode);
        Assert.Equal("enroll_totp", enrollBody.Str("status"));
        var enrollmentToken = enrollBody.Str("enrollmentToken");
        var secretBase32 = enrollBody.Str("secretBase32");
        Assert.NotEmpty(enrollmentToken);
        Assert.NotEmpty(secretBase32);
        Assert.Contains("otpauth://totp/FieldZenPro:", enrollBody.Str("otpauthUri"));

        // Purpose-scoped enrollment token cannot be used as an access token
        var (prematureOverview, _) = await _f.GetJsonAsync(_client, "/api/platform/overview", enrollmentToken);
        Assert.Equal(HttpStatusCode.Unauthorized, prematureOverview.StatusCode);

        // Step 2: Confirm TOTP with deterministic code -> receives platform JWT + 10 recovery codes
        var liveCode = TotpHelper.GenerateCode(secretBase32);
        var (confirmResp, confirmBody) = await _f.PostJsonAsync(_client, "/api/platform/auth/confirm-totp", new
        {
            enrollmentToken,
            code = liveCode
        });
        Assert.Equal(HttpStatusCode.OK, confirmResp.StatusCode);
        var platformToken = confirmBody.Str("token");
        Assert.NotEmpty(platformToken);
        Assert.Equal(7200, confirmBody.GetProperty("expiresInSeconds").GetInt32());

        var recoveryCodes = confirmBody.GetProperty("recoveryCodes").EnumerateArray().Select(x => x.GetString()!).ToList();
        Assert.Equal(10, recoveryCodes.Count);
        Assert.All(recoveryCodes, rc => Assert.Matches(@"^[A-Z0-9]{4}-[A-Z0-9]{4}$", rc));

        // Platform token works on /api/platform/*
        var (meResp, meBody) = await _f.GetJsonAsync(_client, "/api/platform/auth/me", platformToken);
        Assert.Equal(HttpStatusCode.OK, meResp.StatusCode);
        Assert.Equal(FzpFactory.PlatformOwnerEmail, meBody.Str("email"));

        // Platform token is strictly blocked from regular tenant endpoints (403)
        var (custResp, custBody) = await _f.GetJsonAsync(_client, "/api/Customers", platformToken);
        Assert.Equal(HttpStatusCode.Forbidden, custResp.StatusCode);
        Assert.Contains("restricted to /api/platform", custBody.Str("error"));

        var (compMeResp, _) = await _f.GetJsonAsync(_client, "/api/company/me", platformToken);
        Assert.Equal(HttpStatusCode.Forbidden, compMeResp.StatusCode);

        // Step 3: Subsequent login requires TOTP challenge
        var (secondLoginResp, secondLoginBody) = await _f.PostJsonAsync(_client, "/api/platform/auth/login", new
        {
            email = FzpFactory.PlatformOwnerEmail,
            password = FzpFactory.TestPassword
        });
        Assert.Equal(HttpStatusCode.OK, secondLoginResp.StatusCode);
        Assert.Equal("require_totp", secondLoginBody.Str("status"));
        var challenge1 = secondLoginBody.Str("challengeToken");

        // Wrong TOTP code rejected
        var (wrongCodeResp, _) = await _f.PostJsonAsync(_client, "/api/platform/auth/verify-totp", new
        {
            challengeToken = challenge1,
            code = "000000"
        });
        Assert.Equal(HttpStatusCode.Unauthorized, wrongCodeResp.StatusCode);

        // Valid TOTP code accepted
        var (verifyTotpResp, verifyTotpBody) = await _f.PostJsonAsync(_client, "/api/platform/auth/verify-totp", new
        {
            challengeToken = challenge1,
            code = TotpHelper.GenerateCode(secretBase32)
        });
        Assert.Equal(HttpStatusCode.OK, verifyTotpResp.StatusCode);
        Assert.NotEmpty(verifyTotpBody.Str("token"));

        // Step 4: Verify single-use recovery code works once and cannot be replayed
        var (_, thirdLoginBody) = await _f.PostJsonAsync(_client, "/api/platform/auth/login", new
        {
            email = FzpFactory.PlatformOwnerEmail,
            password = FzpFactory.TestPassword
        });
        var challenge2 = thirdLoginBody.Str("challengeToken");

        var (recResp, recBody) = await _f.PostJsonAsync(_client, "/api/platform/auth/verify-totp", new
        {
            challengeToken = challenge2,
            code = recoveryCodes[0]
        });
        Assert.Equal(HttpStatusCode.OK, recResp.StatusCode);
        var recToken = recBody.Str("token");
        Assert.NotEmpty(recToken);

        // Replaying consumed recovery code fails
        var (_, fourthLoginBody) = await _f.PostJsonAsync(_client, "/api/platform/auth/login", new
        {
            email = FzpFactory.PlatformOwnerEmail,
            password = FzpFactory.TestPassword
        });
        var (replayResp, _) = await _f.PostJsonAsync(_client, "/api/platform/auth/verify-totp", new
        {
            challengeToken = fourthLoginBody.Str("challengeToken"),
            code = recoveryCodes[0]
        });
        Assert.Equal(HttpStatusCode.Unauthorized, replayResp.StatusCode);

        // Logout immediately revokes platform session
        var (logoutResp, _) = await _f.PostJsonAsync(_client, "/api/platform/auth/logout", new { }, recToken);
        Assert.Equal(HttpStatusCode.OK, logoutResp.StatusCode);
        var (afterLogoutResp, _) = await _f.GetJsonAsync(_client, "/api/platform/auth/me", recToken);
        Assert.Equal(HttpStatusCode.Unauthorized, afterLogoutResp.StatusCode);
    }

    [Fact]
    public async Task End_to_end_multi_company_control_center_impersonation_modules_suspend_export_purge_billing_and_announcements()
    {
        var (platformToken, ownerTotpSecret) = await AuthenticatePlatformOwnerAsync();

        var suffix = Guid.NewGuid().ToString("N")[..8];
        var companyAName = $"Atlas Engineering {suffix}";
        var companyBName = $"Beacon MEP {suffix}";
        var ceoAEmail = FzpFactory.UniqueEmail("atlas.ceo");
        var ceoBEmail = FzpFactory.UniqueEmail("beacon.ceo");

        // ── 1. Create Company A and Company B via POST /api/platform/tenants ────────────────
        var (createAResp, createABody) = await _f.PostJsonAsync(_client, "/api/platform/tenants", new
        {
            companyName = companyAName,
            legalName = $"{companyAName} (Pvt) Ltd",
            ntnNumber = "1122334-5",
            strnNumber = "3277876111111",
            city = "Lahore",
            contactPhone = "+92-300-1111111",
            planTier = "Growth",
            monthlyFeePkr = 35000m,
            billingCycle = "Monthly",
            subscriptionDays = 30,
            maxUsers = 15,
            maxSessionsPerUser = 3,
            aiMonthlyQuota = 500,
            adminFullName = "Tariq Mahmood",
            adminEmail = ceoAEmail,
            adminPassword = FzpFactory.TestPassword
        }, platformToken);
        Assert.Equal(HttpStatusCode.OK, createAResp.StatusCode);
        int idA = createABody.GetProperty("id").GetInt32();
        string ceoAId = createABody.Str("adminUserId");
        Assert.True(idA > 0);
        Assert.NotEmpty(ceoAId);

        var (createBResp, createBBody) = await _f.PostJsonAsync(_client, "/api/platform/tenants", new
        {
            companyName = companyBName,
            legalName = $"{companyBName} (Pvt) Ltd",
            ntnNumber = "8899001-2",
            strnNumber = "3277876222222",
            city = "Karachi",
            contactPhone = "+92-321-2222222",
            planTier = "Enterprise",
            monthlyFeePkr = 75000m,
            billingCycle = "Monthly",
            subscriptionDays = 365,
            maxUsers = 50,
            maxSessionsPerUser = 5,
            aiMonthlyQuota = 2500,
            adminFullName = "Salman Qureshi",
            adminEmail = ceoBEmail,
            adminPassword = FzpFactory.TestPassword
        }, platformToken);
        Assert.Equal(HttpStatusCode.OK, createBResp.StatusCode);
        int idB = createBBody.GetProperty("id").GetInt32();
        string ceoBId = createBBody.Str("adminUserId");

        // Add an extra staff user in Company A via platform user management
        var staffAEmail = FzpFactory.UniqueEmail("atlas.eng");
        var (staffAResp, staffABody) = await _f.PostJsonAsync(_client, $"/api/platform/tenants/{idA}/users", new
        {
            fullName = "Kamran Engineer",
            email = staffAEmail,
            password = FzpFactory.TestPassword,
            designation = "Senior Engineer",
            role = "Engineer"
        }, platformToken);
        Assert.Equal(HttpStatusCode.OK, staffAResp.StatusCode);
        var staffAId = staffABody.Str("id");

        // Seed real operational records (Customer, Site, Product, Quotation + Revision, SalesInvoice, ARF + Cheque, Expense, WorkOrder) in BOTH companies
        await SeedOperationalCompanyDataAsync(idA, "ATLAS-" + suffix, ceoAId, staffAId);
        await SeedOperationalCompanyDataAsync(idB, "BEACON-" + suffix, ceoBId, null);

        var tokenA = await LoginTenantUserAsync(ceoAEmail);
        var tokenB = await LoginTenantUserAsync(ceoBEmail);

        // ── 2. Read-only Impersonation ──────────────────────────────────────────────────────
        // Blank reason must be rejected with 400
        var (noReasonResp, _) = await _f.PostJsonAsync(_client, $"/api/platform/tenants/{idA}/impersonate", new
        {
            userId = ceoAId,
            reason = "   ",
            readOnly = true
        }, platformToken);
        Assert.Equal(HttpStatusCode.BadRequest, noReasonResp.StatusCode);

        var (impResp, impBody) = await _f.PostJsonAsync(_client, $"/api/platform/tenants/{idA}/impersonate", new
        {
            userId = ceoAId,
            reason = "Support ticket #901: verify customer list",
            readOnly = true
        }, platformToken);
        Assert.Equal(HttpStatusCode.OK, impResp.StatusCode);
        Assert.True(impBody.Bool("readOnly"));
        Assert.Equal(FzpFactory.PlatformOwnerEmail, impBody.Str("impersonatedBy"));
        var impToken = impBody.Str("token");

        // GET /api/company/me exposes impersonatedBy & impersonationReadOnly
        var (impCompanyMeResp, impCompanyMeBody) = await _f.GetJsonAsync(_client, "/api/company/me", impToken);
        Assert.Equal(HttpStatusCode.OK, impCompanyMeResp.StatusCode);
        Assert.Equal(FzpFactory.PlatformOwnerEmail, impCompanyMeBody.Str("impersonatedBy"));
        Assert.True(impCompanyMeBody.Bool("impersonationReadOnly"));

        // GET /api/Customers succeeds (200)
        var (impGetCustResp, impGetCustBody) = await _f.GetJsonAsync(_client, "/api/Customers", impToken);
        Assert.Equal(HttpStatusCode.OK, impGetCustResp.StatusCode);
        Assert.Contains(impGetCustBody.EnumerateArray(), c => c.Str("name").Contains("ATLAS-" + suffix));

        // POST /api/Customers is blocked with 403 impersonation_readonly
        var (impPostCustResp, impPostCustBody) = await _f.PostJsonAsync(_client, "/api/Customers", new
        {
            name = "Blocked Write Customer",
            email = "blocked@test.local",
            phone = "03000000000",
            address = "Lahore",
            taxNumber = "123",
            isProspect = false
        }, impToken);
        Assert.Equal(HttpStatusCode.Forbidden, impPostCustResp.StatusCode);
        Assert.Equal("impersonation_readonly", impPostCustBody.Str("code"));

        // PlatformAuditLogs recorded TENANT_IMPERSONATED
        var (auditResp, auditBody) = await _f.GetJsonAsync(_client, $"/api/platform/audit-logs?tenantId={idA}&action=TENANT_IMPERSONATED", platformToken);
        Assert.Equal(HttpStatusCode.OK, auditResp.StatusCode);
        Assert.True(auditBody.GetProperty("totalCount").GetInt32() >= 1);

        // ── 3. Module Toggle ────────────────────────────────────────────────────────────────
        // Both companies can access /api/Quotation initially
        var (quoteABefore, _) = await _f.GetJsonAsync(_client, "/api/Quotation", tokenA);
        var (quoteBBefore, _) = await _f.GetJsonAsync(_client, "/api/Quotation", tokenB);
        Assert.Equal(HttpStatusCode.OK, quoteABefore.StatusCode);
        Assert.Equal(HttpStatusCode.OK, quoteBBefore.StatusCode);

        // Disable "quotations" on Company A via PUT /api/platform/tenants/{idA}
        var updateModulesResp = await SendJsonAsync(HttpMethod.Put, $"/api/platform/tenants/{idA}", new
        {
            enabledModules = new[] { "crm", "work_orders", "finance_arf", "inventory_store", "procurement", "hr_payroll", "project_docs", "compliance" }
        }, platformToken);
        Assert.Equal(HttpStatusCode.OK, updateModulesResp.StatusCode);

        // Company A gets 403 module_disabled on /api/Quotation, while Company B still gets 200
        var (quoteAAfter, quoteAAfterBody) = await _f.GetJsonAsync(_client, "/api/Quotation", tokenA);
        Assert.Equal(HttpStatusCode.Forbidden, quoteAAfter.StatusCode);
        Assert.Equal("module_disabled", quoteAAfterBody.Str("code"));
        Assert.Equal("quotations", quoteAAfterBody.Str("module"));

        var (quoteBAfter, _) = await _f.GetJsonAsync(_client, "/api/Quotation", tokenB);
        Assert.Equal(HttpStatusCode.OK, quoteBAfter.StatusCode);

        // ── 4. Suspend & Immediate Session Cutoff ───────────────────────────────────────────
        var (suspendResp, _) = await _f.PostJsonAsync(_client, $"/api/platform/tenants/{idA}/suspend", new
        {
            reason = "Subscription overdue by 30 days"
        }, platformToken);
        Assert.Equal(HttpStatusCode.OK, suspendResp.StatusCode);

        // Company A's existing JWT is immediately rejected (401 session_revoked)
        var (meAfterSuspend, meAfterSuspendBody) = await _f.GetJsonAsync(_client, "/api/Auth/me", tokenA);
        Assert.Equal(HttpStatusCode.Unauthorized, meAfterSuspend.StatusCode);
        Assert.Equal("session_revoked", meAfterSuspendBody.Str("code"));

        // Company A cannot sign in (403 company_suspended)
        var (loginSuspendedResp, loginSuspendedBody) = await _f.PostJsonAsync(_client, "/api/Auth/login", new
        {
            email = ceoAEmail,
            password = FzpFactory.TestPassword
        });
        Assert.Equal(HttpStatusCode.Forbidden, loginSuspendedResp.StatusCode);
        Assert.Equal("company_suspended", loginSuspendedBody.Str("code"));

        // Company B is 100% unaffected
        var (meBStillOk, _) = await _f.GetJsonAsync(_client, "/api/Auth/me", tokenB);
        Assert.Equal(HttpStatusCode.OK, meBStillOk.StatusCode);

        // Reactivate Company A -> can sign in again
        var (reactivateResp, _) = await _f.PostJsonAsync(_client, $"/api/platform/tenants/{idA}/reactivate", new { }, platformToken);
        Assert.Equal(HttpStatusCode.OK, reactivateResp.StatusCode);
        tokenA = await LoginTenantUserAsync(ceoAEmail);
        Assert.NotEmpty(tokenA);

        // ── 5. PKR Manual Billing & Platform Announcements ──────────────────────────────────
        var (invCreateResp, invCreateBody) = await _f.PostJsonAsync(_client, "/api/platform/billing/invoices", new
        {
            tenantId = idB,
            periodLabel = "Dec 2026",
            amountPkr = 75000m,
            dueDate = DateTime.UtcNow.AddDays(10),
            notes = "Annual enterprise installment"
        }, platformToken);
        Assert.Equal(HttpStatusCode.OK, invCreateResp.StatusCode);
        int platformInvId = invCreateBody.GetProperty("id").GetInt32();
        Assert.Equal("Pending", invCreateBody.Str("status"));

        var (markPaidResp, markPaidBody) = await _f.PostJsonAsync(_client, $"/api/platform/billing/invoices/{platformInvId}/mark-paid", new
        {
            paymentMethod = "Raast",
            paymentReference = "RAAST-TXN-778899"
        }, platformToken);
        Assert.Equal(HttpStatusCode.OK, markPaidResp.StatusCode);
        Assert.Equal("Paid", markPaidBody.Str("status"));
        Assert.Equal("Raast", markPaidBody.Str("paymentMethod"));

        var annTitle = $"Maintenance Window {suffix}";
        var (annCreateResp, _) = await _f.PostJsonAsync(_client, "/api/platform/announcements", new
        {
            title = annTitle,
            message = "Planned 15-minute database maintenance tonight at 02:00 PKT.",
            severity = "warning",
            expiresAt = DateTime.UtcNow.AddHours(6)
        }, platformToken);
        Assert.Equal(HttpStatusCode.OK, annCreateResp.StatusCode);

        var (compAnnResp, compAnnBody) = await _f.GetJsonAsync(_client, "/api/company/announcements", tokenB);
        Assert.Equal(HttpStatusCode.OK, compAnnResp.StatusCode);
        Assert.Contains(compAnnBody.EnumerateArray(), a => a.Str("title") == annTitle && a.Str("severity") == "warning");

        // ── 6. Protected Flagship Tenant 3 Guard ────────────────────────────────────────────
        var (deleteFlagshipResp, _) = await _f.PostJsonAsync(_client, "/api/platform/tenants/3/soft-delete", new { reason = "test" }, platformToken);
        Assert.Equal(HttpStatusCode.BadRequest, deleteFlagshipResp.StatusCode);

        // ── 7. Soft-Delete, ZIP Export & TOTP-Verified Isolated Purge ───────────────────────
        // Purge before soft-delete must fail (400)
        var (prematurePurgeResp, _) = await _f.PostJsonAsync(_client, $"/api/platform/tenants/{idA}/purge", new
        {
            totpCode = TotpHelper.GenerateCode(ownerTotpSecret),
            confirmCompanyName = companyAName
        }, platformToken);
        Assert.Equal(HttpStatusCode.BadRequest, prematurePurgeResp.StatusCode);

        // Soft-delete Company A
        var (softDelResp, _) = await _f.PostJsonAsync(_client, $"/api/platform/tenants/{idA}/soft-delete", new
        {
            reason = "Contract ended; customer requested archive & purge"
        }, platformToken);
        Assert.Equal(HttpStatusCode.OK, softDelResp.StatusCode);

        // Company A session is immediately cut off
        var (meAfterSoftDel, _) = await _f.GetJsonAsync(_client, "/api/Auth/me", tokenA);
        Assert.Equal(HttpStatusCode.Unauthorized, meAfterSoftDel.StatusCode);

        // Export Company A .zip archive
        using var exportReq = new HttpRequestMessage(HttpMethod.Get, $"/api/platform/tenants/{idA}/export");
        exportReq.Headers.Authorization = new("Bearer", platformToken);
        var exportResp = await _client.SendAsync(exportReq);
        Assert.Equal(HttpStatusCode.OK, exportResp.StatusCode);
        Assert.Equal("application/zip", exportResp.Content.Headers.ContentType?.MediaType);

        var zipBytes = await exportResp.Content.ReadAsByteArrayAsync();
        Assert.True(zipBytes.Length > 200);
        using (var zipStream = new MemoryStream(zipBytes))
        using (var zip = new ZipArchive(zipStream, ZipArchiveMode.Read))
        {
            var entryNames = zip.Entries.Select(e => e.FullName).ToHashSet();
            var expectedEntries = new[]
            {
                "company.json", "users.json", "customers.json", "sites.json", "products.json",
                "quotations.json", "sales_invoices.json", "arfs.json", "expenses.json", "work_orders.json"
            };
            foreach (var expected in expectedEntries)
                Assert.Contains(expected, entryNames);

            using var custReader = new StreamReader(zip.GetEntry("customers.json")!.Open());
            var customersJson = await custReader.ReadToEndAsync();
            Assert.Contains("ATLAS-" + suffix, customersJson);
            Assert.DoesNotContain("BEACON-" + suffix, customersJson);
        }

        // Wrong TOTP on purge -> rejected
        var (badTotpPurge, _) = await _f.PostJsonAsync(_client, $"/api/platform/tenants/{idA}/purge", new
        {
            totpCode = "000000",
            confirmCompanyName = companyAName
        }, platformToken);
        Assert.Equal(HttpStatusCode.BadRequest, badTotpPurge.StatusCode);

        // Execute live TOTP-verified purge of Company A
        var (purgeResp, _) = await _f.PostJsonAsync(_client, $"/api/platform/tenants/{idA}/purge", new
        {
            totpCode = TotpHelper.GenerateCode(ownerTotpSecret),
            confirmCompanyName = companyAName
        }, platformToken);
        Assert.Equal(HttpStatusCode.OK, purgeResp.StatusCode);

        // Verify Company A and ALL its entities/users are 100% gone, while Company B is 100% intact!
        using (var scope = _f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();

            Assert.False(await db.Tenants.AsNoTracking().AnyAsync(t => t.Id == idA));
            Assert.Equal(0, await db.TenantSettings.IgnoreQueryFilters().CountAsync(x => x.TenantId == idA));
            Assert.Equal(0, await db.Offices.IgnoreQueryFilters().CountAsync(x => x.TenantId == idA));
            Assert.Equal(0, await db.Customers.IgnoreQueryFilters().CountAsync(x => x.TenantId == idA));
            Assert.Equal(0, await db.Sites.IgnoreQueryFilters().CountAsync(x => x.TenantId == idA));
            Assert.Equal(0, await db.Products.IgnoreQueryFilters().CountAsync(x => x.TenantId == idA));
            Assert.Equal(0, await db.Quotations.IgnoreQueryFilters().CountAsync(x => x.TenantId == idA));
            Assert.Equal(0, await db.SalesInvoices.IgnoreQueryFilters().CountAsync(x => x.TenantId == idA));
            Assert.Equal(0, await db.AmountRequestForms.IgnoreQueryFilters().CountAsync(x => x.TenantId == idA));
            Assert.Equal(0, await db.Cheques.IgnoreQueryFilters().CountAsync(x => x.TenantId == idA));
            Assert.Equal(0, await db.Expenses.IgnoreQueryFilters().CountAsync(x => x.TenantId == idA));
            Assert.Equal(0, await db.WorkOrders.IgnoreQueryFilters().CountAsync(x => x.TenantId == idA));
            Assert.Equal(0, await db.Users.CountAsync(x => x.TenantId == idA));
            Assert.Equal(0, await db.UserSessions.CountAsync(x => x.TenantId == idA));

            // Company B remains 100% intact across every table
            Assert.True(await db.Tenants.AsNoTracking().AnyAsync(t => t.Id == idB));
            Assert.Equal(1, await db.TenantSettings.IgnoreQueryFilters().CountAsync(x => x.TenantId == idB));
            Assert.True(await db.Offices.IgnoreQueryFilters().CountAsync(x => x.TenantId == idB) >= 1);
            Assert.Equal(1, await db.Customers.IgnoreQueryFilters().CountAsync(x => x.TenantId == idB));
            Assert.Equal(1, await db.Sites.IgnoreQueryFilters().CountAsync(x => x.TenantId == idB));
            Assert.Equal(1, await db.Products.IgnoreQueryFilters().CountAsync(x => x.TenantId == idB));
            Assert.Equal(2, await db.Quotations.IgnoreQueryFilters().CountAsync(x => x.TenantId == idB));
            Assert.Equal(1, await db.SalesInvoices.IgnoreQueryFilters().CountAsync(x => x.TenantId == idB));
            Assert.Equal(1, await db.AmountRequestForms.IgnoreQueryFilters().CountAsync(x => x.TenantId == idB));
            Assert.Equal(1, await db.Cheques.IgnoreQueryFilters().CountAsync(x => x.TenantId == idB));
            Assert.Equal(1, await db.Expenses.IgnoreQueryFilters().CountAsync(x => x.TenantId == idB));
            Assert.Equal(1, await db.WorkOrders.IgnoreQueryFilters().CountAsync(x => x.TenantId == idB));
            Assert.True(await db.Users.CountAsync(x => x.TenantId == idB) >= 1);

            // Platform audit trail preserved the purge record
            Assert.True(await db.PlatformAuditLogs.AnyAsync(a => a.Action == "TENANT_PURGED" && a.TargetTenantId == idA));
        }

        // Company B continues operating seamlessly over HTTP
        var (custBAfterPurge, custBAfterPurgeBody) = await _f.GetJsonAsync(_client, "/api/Customers", tokenB);
        Assert.Equal(HttpStatusCode.OK, custBAfterPurge.StatusCode);
        Assert.Contains(custBAfterPurgeBody.EnumerateArray(), c => c.Str("name").Contains("BEACON-" + suffix));
    }

    private async Task SeedOperationalCompanyDataAsync(int tenantId, string tag, string ceoUserId, string? staffUserId)
    {
        using var scope = _f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();

        var category = new Category
        {
            TenantId = tenantId,
            Name = $"{tag}-FireSafety"
        };
        db.Categories.Add(category);

        var customer = new Customer
        {
            TenantId = tenantId,
            Name = $"{tag}-Customer",
            Email = $"client.{tag.ToLowerInvariant()}@test.local",
            Phone = "03001234567",
            Address = "Industrial Zone",
            IsProspect = false
        };
        db.Customers.Add(customer);
        await db.SaveChangesAsync();

        var site = new Site
        {
            TenantId = tenantId,
            Name = $"{tag}-Plant-Site",
            City = "Lahore",
            Address = "Plot 12",
            CustomerId = customer.Id
        };
        db.Sites.Add(site);

        var product = new Product
        {
            TenantId = tenantId,
            CategoryId = category.Id,
            Name = $"{tag}-Detector",
            ItemCode = $"{tag}-DET-01",
            Price = 12500m,
            CostPrice = 8500m
        };
        db.Products.Add(product);
        await db.SaveChangesAsync();

        // Link staff user to Site & Customer to test AspNetUsers -> Site/Customer FK cycle breaking on purge
        if (!string.IsNullOrEmpty(staffUserId))
        {
            var staff = await db.Users.FirstAsync(u => u.Id == staffUserId);
            staff.SiteId = site.Id;
            staff.CustomerId = customer.Id;
            await db.SaveChangesAsync();
        }

        var parentQuote = new Quotation
        {
            TenantId = tenantId,
            QuoteNumber = $"{tag}-QT-001",
            CustomerId = customer.Id,
            SiteId = site.Id,
            IssueDate = DateTime.UtcNow,
            ExpiryDate = DateTime.UtcNow.AddDays(30),
            ValidUntil = DateTime.UtcNow.AddDays(30),
            SubTotal = 25000m,
            GrandTotal = 25000m,
            CreatedByUserId = ceoUserId,
            Items = new List<QuotationItem>
            {
                new()
                {
                    TenantId = tenantId,
                    ProductId = product.Id,
                    Description = $"{tag} Smoke Detector",
                    Quantity = 2,
                    UnitPrice = 12500m
                }
            }
        };
        db.Quotations.Add(parentQuote);
        await db.SaveChangesAsync();

        // Child revision quote referencing ParentQuoteId to test self-referential FK cycle breaking on purge
        var revisionQuote = new Quotation
        {
            TenantId = tenantId,
            QuoteNumber = $"{tag}-QT-001-R1",
            CustomerId = customer.Id,
            SiteId = site.Id,
            ParentQuoteId = parentQuote.Id,
            RevisionNumber = 1,
            IssueDate = DateTime.UtcNow,
            ExpiryDate = DateTime.UtcNow.AddDays(30),
            ValidUntil = DateTime.UtcNow.AddDays(30),
            SubTotal = 24000m,
            GrandTotal = 24000m,
            CreatedByUserId = ceoUserId
        };
        db.Quotations.Add(revisionQuote);

        var salesInvoice = new SalesInvoice
        {
            TenantId = tenantId,
            InvoiceNumber = $"{tag}-SINV-001",
            InvoiceDate = DateTime.UtcNow,
            CustomerName = customer.Name,
            SiteName = site.Name,
            SubTotal = 25000m,
            GstPercentage = 18m,
            GstAmount = 4500m,
            GrandTotal = 29500m,
            CreatedByUserId = ceoUserId,
            Items = new List<SalesInvoiceItem>
            {
                new()
                {
                    TenantId = tenantId,
                    SNo = 1,
                    Description = $"{tag} Smoke Detector",
                    Quantity = 2m,
                    Unit = "Nos",
                    Rate = 12500m,
                    Amount = 25000m
                }
            }
        };
        db.SalesInvoices.Add(salesInvoice);

        var cheque = new Cheque
        {
            TenantId = tenantId,
            ChequeNumber = $"{tag}-CHQ-100",
            BankName = "Meezan Bank",
            AccountName = tag,
            AccountNumber = "0101010101",
            InitialAmount = 50000m
        };
        db.Cheques.Add(cheque);
        await db.SaveChangesAsync();

        var arf = new AmountRequestForm
        {
            TenantId = tenantId,
            ArfNumber = $"{tag}-ARF-001",
            EmployeeName = "Site Engineer",
            EmployeeEmail = $"eng.{tag.ToLowerInvariant()}@test.local",
            AdvanceRequested = 15000m,
            SiteId = site.Id,
            PurposeOfAdvance = "Site mobilization",
            Status = "Released",
            Payments = new List<AmountRequestPayment>
            {
                new()
                {
                    TenantId = tenantId,
                    ReleasedDate = DateTime.UtcNow,
                    ReleasedAmount = 15000m,
                    ModeOfPayment = "Cheque",
                    ReceivedBy = "Site Engineer",
                    ChequeId = cheque.Id
                }
            }
        };
        db.AmountRequestForms.Add(arf);
        await db.SaveChangesAsync();

        var expense = new Expense
        {
            TenantId = tenantId,
            SiteId = site.Id,
            AmountRequestFormId = arf.Id,
            CreatedByEmail = $"eng.{tag.ToLowerInvariant()}@test.local",
            Status = "Pending",
            Items = new List<ExpenseItem>
            {
                new()
                {
                    TenantId = tenantId,
                    ExpenseDate = DateTime.UtcNow,
                    EmployeeName = "Site Engineer",
                    ExpenseType = "Fuel",
                    DescriptionItems = "Generator Diesel",
                    Amount = 5000m
                }
            }
        };
        db.Expenses.Add(expense);

        var workOrder = new WorkOrder
        {
            TenantId = tenantId,
            JobNumber = $"{tag}-JOB-001",
            Description = $"{tag} Preventive Maintenance",
            CustomerId = customer.Id,
            SiteId = site.Id,
            ReferenceQuotationId = parentQuote.Id,
            TechnicianId = staffUserId ?? ceoUserId,
            ScheduledDate = DateTime.UtcNow.AddDays(2),
            CreatedAt = DateTime.UtcNow,
            Status = WorkOrderStatus.Created
        };
        db.WorkOrders.Add(workOrder);

        await db.SaveChangesAsync();
    }
}
