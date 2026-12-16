using System;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text;
using System.Threading.Tasks;
using ClosedXML.Excel;
using FieldZenPro.Application.DTOs.SalesInvoices;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Constants;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace FieldZenPro.Tests;

[Collection("api")]
public class MultiCompanyBrandingAndPermissionsTests
{
    private readonly FzpFactory _f;

    public MultiCompanyBrandingAndPermissionsTests(FzpFactory factory) => _f = factory;

    private async Task<string> LoginAsync(HttpClient client, string email)
    {
        var (_, body) = await _f.PostJsonAsync(client, "/api/Auth/login", new { email, password = FzpFactory.TestPassword });
        return body.Str("token");
    }

    [Fact]
    public async Task Newly_registered_company_gets_neutral_branding_prefixes_and_never_leaks_legacy_branding()
    {
        var client = _f.CreateClient();
        var ceoEmail = FzpFactory.UniqueEmail("lahoreceo");

        var (regResp, _) = await _f.PostJsonAsync(client, "/api/Auth/register", new
        {
            companyName = "Lahore MEP Solutions Pvt Ltd",
            fullName = "Bilal Ahmed",
            email = ceoEmail,
            password = FzpFactory.TestPassword
        });
        Assert.Equal(HttpStatusCode.OK, regResp.StatusCode);

        var token = await LoginAsync(client, ceoEmail);
        Assert.NotEmpty(token);

        var (meResp, meBody) = await _f.GetJsonAsync(client, "/api/company/me", token);
        Assert.Equal(HttpStatusCode.OK, meResp.StatusCode);
        var company = meBody.GetProperty("company");
        Assert.Equal("Lahore MEP Solutions Pvt Ltd", company.Str("displayName"));
        Assert.Equal("QT", company.Str("quotationPrefix"));
        Assert.Equal("INV-", company.Str("invoicePrefix"));
        Assert.Equal("EMP", company.Str("employeePrefix"));
        Assert.Equal("", company.Str("ntnNumber"));

        var caps = meBody.GetProperty("capabilities").EnumerateArray().Select(c => c.GetString()!).ToList();
        Assert.Contains(Capabilities.CeoOverride, caps);
        Assert.Contains(Capabilities.SettingsManage, caps);

        // Update company NTN & prefix via /api/company/settings and verify persistence
        var (_, currentSettings) = await _f.GetJsonAsync(client, "/api/company/settings", token);
        using var putReq = new HttpRequestMessage(HttpMethod.Put, "/api/company/settings")
        {
            Content = JsonContent.Create(new
            {
                legalName = "LAHORE MEP SOLUTIONS (PVT) LTD.",
                displayName = "Lahore MEP",
                tagline = "HVAC & Fire Engineering",
                ntnNumber = "9911223-8",
                strnNumber = "3277876112233",
                currency = "PKR",
                timeZone = "Asia/Karachi",
                defaultGstPercent = 18m,
                defaultProvincialTaxPercent = 16m,
                defaultIncomeTaxPercent = 0m,
                quotationPrefix = "LMEP-Q",
                invoicePrefix = "LMEP-INV-",
                employeePrefix = "LMEP",
                arfPrefix = "ARF",
                poPrefix = "PO",
                workOrderPrefix = "JOB",
                useLegacyStaticLetterhead = false
            })
        };
        putReq.Headers.Authorization = new("Bearer", token);
        var putResp = await client.SendAsync(putReq);
        Assert.Equal(HttpStatusCode.OK, putResp.StatusCode);

        // Create a Sales Invoice without passing companyNtnRef -> must auto-populate "9911223-8" (never "7600035-3")
        var (invResp, invBody) = await _f.PostJsonAsync(client, "/api/SalesInvoice", new
        {
            invoiceNumber = "LMEP-INV-0001",
            invoiceDate = DateTime.UtcNow,
            invoiceType = "Sales Tax Invoice",
            customerName = "Packages Mall",
            contactPerson = "Procurement Manager",
            siteName = "Walton Road",
            siteNtn = "1234567-8",
            projectName = "Chiller Retrofit",
            scopeOfWork = "Supply & Testing",
            poRef = "PO-88",
            sesRef = "",
            companyNtnRef = "",
            subTotal = 100000m,
            gstPercentage = 18m,
            gstAmount = 18000m,
            grandTotal = 118000m,
            amountInWords = "One Hundred Eighteen Thousand Rupees Only",
            items = new[]
            {
                new { sNo = 1, itemReferenceNumber = "CH-1", description = "Valve Assembly", quantity = 2m, unit = "Nos", rate = 50000m, amount = 100000m }
            }
        }, token);
        Assert.Equal(HttpStatusCode.OK, invResp.StatusCode);
        Assert.Equal("9911223-8", invBody.Str("companyNtnRef"));
        var invId = invBody.GetProperty("id").GetInt32();

        // Download Sales Invoice PDF and verify non-empty valid PDF header (%PDF)
        using var pdfReq = new HttpRequestMessage(HttpMethod.Get, $"/api/SalesInvoice/{invId}/pdf");
        pdfReq.Headers.Authorization = new("Bearer", token);
        var pdfResp = await client.SendAsync(pdfReq);
        Assert.Equal(HttpStatusCode.OK, pdfResp.StatusCode);
        var pdfBytes = await pdfResp.Content.ReadAsByteArrayAsync();
        Assert.True(pdfBytes.Length > 500);
        Assert.Equal("%PDF", Encoding.ASCII.GetString(pdfBytes, 0, 4));
    }

    [Fact]
    public async Task Dynamic_user_capability_grants_and_revokes_take_effect_immediately_and_stay_isolated_per_company()
    {
        var tenantA = await _f.CreateTenantAsync("Cap Co A");
        var tenantB = await _f.CreateTenantAsync("Cap Co B");

        var ceoA = FzpFactory.UniqueEmail("ceoa");
        var techA = FzpFactory.UniqueEmail("techa");
        var techB = FzpFactory.UniqueEmail("techb");

        await _f.CreateUserAsync(tenantA, ceoA, role: "CEO");
        var techAId = await _f.CreateUserAsync(tenantA, techA, role: "Technician");
        await _f.CreateUserAsync(tenantB, techB, role: "Technician");

        var client = _f.CreateClient();
        var ceoAToken = await LoginAsync(client, ceoA);
        var techAToken = await LoginAsync(client, techA);
        var techBToken = await LoginAsync(client, techB);

        // Technician A initially does NOT have supply_quotations.access -> 403 Forbidden
        var (beforeResp, _) = await _f.GetJsonAsync(client, "/api/SupplyQuotation", techAToken);
        Assert.Equal(HttpStatusCode.Forbidden, beforeResp.StatusCode);

        // CEO A grants supply_quotations.access to Technician A
        using (var grantReq = new HttpRequestMessage(HttpMethod.Put, "/api/company/permissions/user")
        {
            Content = JsonContent.Create(new
            {
                userId = techAId,
                capability = Capabilities.SupplyQuotationsAccess,
                isGranted = true
            })
        })
        {
            grantReq.Headers.Authorization = new("Bearer", ceoAToken);
            Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(grantReq)).StatusCode);
        }

        // Technician A can immediately access SupplyQuotation (200 OK), while Company B's technician still gets 403!
        var (afterAResp, _) = await _f.GetJsonAsync(client, "/api/SupplyQuotation", techAToken);
        Assert.Equal(HttpStatusCode.OK, afterAResp.StatusCode);

        var (afterBResp, _) = await _f.GetJsonAsync(client, "/api/SupplyQuotation", techBToken);
        Assert.Equal(HttpStatusCode.Forbidden, afterBResp.StatusCode);

        // CEO A cannot touch Company B's user permissions
        using var crossTenantReq = new HttpRequestMessage(HttpMethod.Put, "/api/company/permissions/user")
        {
            Content = JsonContent.Create(new
            {
                userId = "non-existent-in-A",
                capability = Capabilities.SupplyQuotationsAccess,
                isGranted = true
            })
        };
        crossTenantReq.Headers.Authorization = new("Bearer", ceoAToken);
        Assert.NotEqual(HttpStatusCode.OK, (await client.SendAsync(crossTenantReq)).StatusCode);
    }
}
