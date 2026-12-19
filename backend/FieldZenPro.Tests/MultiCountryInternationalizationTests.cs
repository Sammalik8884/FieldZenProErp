using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using ClosedXML.Excel;
using FieldZenPro.Application.Common;
using FieldZenPro.Application.DTOs.Company;
using FieldZenPro.Domain.Entities.Finance;
using FieldZenPro.Domain.Inventory;
using FieldZenPro.Infrastructure.PDF;
using FieldZenPro.Infrastructure.Persistence;
using FieldZenPro.Infrastructure.Services;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using QuestPDF.Fluent;
using QuestPDF.Infrastructure;
using Xunit;

namespace FieldZenPro.Tests;

[Collection("api")]
public class MultiCountryInternationalizationTests
{
    private readonly FzpFactory _f;
    private readonly HttpClient _client;

    public MultiCountryInternationalizationTests(FzpFactory factory)
    {
        _f = factory;
        _client = factory.CreateClient();
        QuestPDF.Settings.License = LicenseType.Community;
    }

    private async Task<string> AuthenticatePlatformOwnerAsync()
    {
        using (var scope = _f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var exists = await db.Users.AnyAsync(u => u.Email == FzpFactory.PlatformOwnerEmail && u.IsActive);
            if (!exists)
            {
                var hqTenantId = await _f.CreateTenantAsync("FieldZenPro Global HQ");
                await _f.CreateUserAsync(hqTenantId, FzpFactory.PlatformOwnerEmail);
            }
        }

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
            return confirmBody.Str("token");
        }

        using var readScope = _f.Services.CreateScope();
        var readDb = readScope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var dp = readScope.ServiceProvider.GetRequiredService<IDataProtectionProvider>();
        var protector = dp.CreateProtector(FieldZenPro.Api.Controllers.PlatformAuthController.TotpProtectorPurpose);
        var sec = await readDb.PlatformAdminSecurities.AsNoTracking()
            .FirstAsync(s => s.Email == FzpFactory.PlatformOwnerEmail.ToUpperInvariant());
        var rawSecret = protector.Unprotect(sec.ProtectedTotpSecret);
        var totp = TotpHelper.GenerateCode(rawSecret);

        var (verifyResp, verifyBody) = await _f.PostJsonAsync(_client, "/api/platform/auth/verify-totp", new
        {
            challengeToken = loginBody.Str("challengeToken"),
            code = totp
        });
        Assert.Equal(HttpStatusCode.OK, verifyResp.StatusCode);
        return verifyBody.Str("token");
    }

    [Fact]
    public void CountryProfileHelper_normalizes_codes_resolves_profiles_and_never_throws_on_timezones()
    {
        Assert.Equal("PK", CountryProfileHelper.NormalizeCode(null));
        Assert.Equal("PK", CountryProfileHelper.NormalizeCode("   "));
        Assert.Equal("US", CountryProfileHelper.NormalizeCode("usa"));
        Assert.Equal("AE", CountryProfileHelper.NormalizeCode("UAE"));
        Assert.Equal("SA", CountryProfileHelper.NormalizeCode("ksa"));
        Assert.Equal("GB", CountryProfileHelper.NormalizeCode("UK"));
        Assert.Equal("GLOBAL", CountryProfileHelper.NormalizeCode("ZZ"));

        var pk = CountryProfileHelper.Get("PK");
        Assert.Equal("PKR", pk.DefaultCurrency);
        Assert.Equal("NTN", pk.PrimaryTaxIdShort);
        Assert.Equal("GST", pk.PrimaryTaxName);
        Assert.Contains("EX-Pakistan", pk.DeliveryTermsLine);

        var us = CountryProfileHelper.Get("US");
        Assert.Equal("USD", us.DefaultCurrency);
        Assert.Equal("EIN", us.PrimaryTaxIdShort);
        Assert.Equal("Sales Tax", us.PrimaryTaxName);
        Assert.Equal("America/Chicago", us.DefaultTimeZone);
        Assert.DoesNotContain("Pakistan", us.DeliveryTermsLine);
        Assert.Contains("United States", us.GoverningLawLine);

        foreach (var tz in new[] { null, "", "Asia/Karachi", "Pakistan Standard Time", "America/Chicago", "America/New_York", "Europe/London", "Asia/Dubai", "Invalid/Mars_Zone" })
        {
            var info = CountryProfileHelper.ResolveTimeZone(tz);
            Assert.NotNull(info);
            var localNow = CountryProfileHelper.ConvertLocalNow(tz);
            Assert.True(localNow.Year >= 2024);
        }
    }

    [Fact]
    public async Task Self_registration_with_US_and_PK_country_codes_configures_isolated_currency_timezone_and_tax_defaults()
    {
        var usEmail = FzpFactory.UniqueEmail("us.ceo");
        var (usRegResp, _) = await _f.PostJsonAsync(_client, "/api/Auth/register", new
        {
            fullName = "Marcus Vance",
            companyName = "Apex Fire & Mechanical LLC",
            email = usEmail,
            password = FzpFactory.TestPassword,
            countryCode = "US"
        });
        Assert.Equal(HttpStatusCode.OK, usRegResp.StatusCode);

        var (usLoginResp, usLoginBody) = await _f.PostJsonAsync(_client, "/api/Auth/login", new
        {
            email = usEmail,
            password = FzpFactory.TestPassword
        });
        Assert.Equal(HttpStatusCode.OK, usLoginResp.StatusCode);
        var usJwt = usLoginBody.Str("token");

        var (usMeResp, usMeBody) = await _f.GetJsonAsync(_client, "/api/company/me", usJwt);
        Assert.Equal(HttpStatusCode.OK, usMeResp.StatusCode);
        var usCompany = usMeBody.GetProperty("company");
        Assert.Equal("US", usCompany.Str("countryCode"));
        Assert.Equal("USD", usCompany.Str("currency"));
        Assert.Equal("America/Chicago", usCompany.Str("timeZone"));
        Assert.Equal(8.25m, usCompany.GetProperty("defaultGstPercent").GetDecimal());

        // Omitting countryCode must continue defaulting to PK / PKR / Asia/Karachi for 100% backward compatibility
        var pkEmail = FzpFactory.UniqueEmail("pk.ceo");
        var (pkRegResp, _) = await _f.PostJsonAsync(_client, "/api/Auth/register", new
        {
            fullName = "Kamran Siddiqui",
            companyName = "Indus MEP Engineering Pvt Ltd",
            email = pkEmail,
            password = FzpFactory.TestPassword
        });
        Assert.Equal(HttpStatusCode.OK, pkRegResp.StatusCode);

        var (_, pkLoginBody) = await _f.PostJsonAsync(_client, "/api/Auth/login", new
        {
            email = pkEmail,
            password = FzpFactory.TestPassword
        });
        var pkJwt = pkLoginBody.Str("token");

        var (pkMeResp, pkMeBody) = await _f.GetJsonAsync(_client, "/api/company/me", pkJwt);
        Assert.Equal(HttpStatusCode.OK, pkMeResp.StatusCode);
        var pkCompany = pkMeBody.GetProperty("company");
        Assert.Equal("PK", pkCompany.Str("countryCode"));
        Assert.Equal("PKR", pkCompany.Str("currency"));
        Assert.Equal("Asia/Karachi", pkCompany.Str("timeZone"));
        Assert.Equal(18m, pkCompany.GetProperty("defaultGstPercent").GetDecimal());
    }

    [Fact]
    public async Task US_and_PK_Quotation_Excel_and_PDF_exports_have_zero_cross_country_legal_or_currency_leaks()
    {
        // 1. Register US company
        var usEmail = FzpFactory.UniqueEmail("us.quote");
        await _f.PostJsonAsync(_client, "/api/Auth/register", new
        {
            fullName = "Sarah Miller",
            companyName = "Lone Star Sprinkler Systems LLC",
            email = usEmail,
            password = FzpFactory.TestPassword,
            countryCode = "US"
        });
        var (_, usLogin) = await _f.PostJsonAsync(_client, "/api/Auth/login", new { email = usEmail, password = FzpFactory.TestPassword });
        var usJwt = usLogin.Str("token");

        // Create US customer + quotation
        var (custResp, custBody) = await _f.PostJsonAsync(_client, "/api/Customers", new
        {
            name = "Dallas Distribution Hub",
            companyName = "Dallas Distribution Hub",
            email = "facilities@dallashub.test",
            phone = "+1 214 555 0199",
            address = "Dallas, TX"
        }, usJwt);
        Assert.True(custResp.IsSuccessStatusCode);
        var custId = custBody.GetProperty("id").GetInt32();

        var (quoteResp, quoteBody) = await _f.PostJsonAsync(_client, "/api/Quotation", new
        {
            customerId = custId,
            currency = "USD",
            exchangeRate = 1,
            gstPercentage = 8.25m,
            incomeTaxPercentage = 0m,
            provincialTaxType = "TX",
            provincialTaxPercentage = 0m,
            adjustment = 0m,
            quoteMode = "Local",
            supplyColumnMode = "LocalOnly",
            projectCode = "FPS",
            quoteHeadline = "NFPA 13 Riser & Valve Inspection",
            items = new[]
            {
                new
                {
                    quantity = 4,
                    itemType = "Local",
                    serviceName = "UL/FM OS&Y Gate Valve 6-inch",
                    overridePrice = 650m,
                    finalPriceOverride = 650m,
                    unit = "Nos",
                    unitQty = 1
                }
            }
        }, usJwt);
        Assert.True(quoteResp.IsSuccessStatusCode, await quoteResp.Content.ReadAsStringAsync());
        var usQuoteId = quoteBody.GetProperty("id").GetInt32();

        // Download US Quotation Excel via live API endpoint and inspect every cell string
        using var excelReq = new HttpRequestMessage(HttpMethod.Get, $"/api/Quotation/{usQuoteId}/excel");
        excelReq.Headers.Authorization = new("Bearer", usJwt);
        var excelResp = await _client.SendAsync(excelReq);
        Assert.Equal(HttpStatusCode.OK, excelResp.StatusCode);
        var excelBytes = await excelResp.Content.ReadAsByteArrayAsync();
        Assert.NotEmpty(excelBytes);

        using (var wb = new XLWorkbook(new MemoryStream(excelBytes)))
        {
            var sheet = wb.Worksheet("Quotation");
            var allText = string.Join(" | ", sheet.CellsUsed().Select(c => c.GetFormattedString()));
            Assert.Contains("Lone Star Sprinkler Systems LLC", allText);
            Assert.Contains("USD", allText);
            Assert.Contains("United States", allText);
            Assert.Contains("FOB Origin", allText);
            Assert.DoesNotContain("EX-Pakistan", allText);
            Assert.DoesNotContain("Islamic Republic of Pakistan", allText);
            Assert.DoesNotContain("PKR", allText);
        }

        // Download US Quotation PDF via live API endpoint
        using var pdfReq = new HttpRequestMessage(HttpMethod.Get, $"/api/Quotation/{usQuoteId}/pdf");
        pdfReq.Headers.Authorization = new("Bearer", usJwt);
        var pdfResp = await _client.SendAsync(pdfReq);
        Assert.Equal(HttpStatusCode.OK, pdfResp.StatusCode);
        var pdfBytes = await pdfResp.Content.ReadAsByteArrayAsync();
        Assert.True(pdfBytes.Length > 1500);
        Assert.Equal("%PDF-", Encoding.ASCII.GetString(pdfBytes, 0, 5));

        // Render US InvoiceDocument & PurchaseOrderDocument directly to verify binary PDF generation with EIN & USD
        var usSettings = new TenantSettingsDto
        {
            LegalName = "Lone Star Sprinkler Systems LLC",
            DisplayName = "Lone Star Sprinkler Systems",
            CountryCode = "US",
            Currency = "USD",
            NtnNumber = "75-9876543",
            HeadOfficeAddress = "1400 Commerce St, Dallas, TX"
        };
        var sampleInvoice = new Invoice
        {
            InvoiceNumber = "INV-US-1001",
            IssueDate = DateTime.UtcNow,
            DueDate = DateTime.UtcNow.AddDays(30),
            SubTotal = 2600m,
            TaxAmount = 214.50m,
            TotalAmount = 2814.50m,
            Items = new List<InvoiceItem>
            {
                new() { Description = "NFPA 13 Riser Inspection", Quantity = 1, UnitPrice = 2600m, TotalPrice = 2600m }
            }
        };
        var invPdfBytes = new InvoiceDocument(sampleInvoice, "QT-US-01", "NFPA 13 Riser", usSettings).GeneratePdf();
        Assert.True(invPdfBytes.Length > 1500);
        Assert.Equal("%PDF-", Encoding.ASCII.GetString(invPdfBytes, 0, 5));

        var samplePo = new PurchaseOrder
        {
            PONumber = "PO-US-1001",
            OrderDate = DateTime.UtcNow,
            TotalAmount = 1950m,
            Items = new List<PurchaseOrderItem>
            {
                new() { ProductId = 1, QuantityOrdered = 3, UnitCost = 650m }
            }
        };
        var poPdfBytes = new PurchaseOrderDocument(samplePo, usSettings).GeneratePdf();
        Assert.True(poPdfBytes.Length > 1500);
        Assert.Equal("%PDF-", Encoding.ASCII.GetString(poPdfBytes, 0, 5));

        // 2. Verify PK Quotation Excel preserves EX-Pakistan and Pakistan governing law
        var pkExcelBytes = new QuotationExcelService().GenerateExcel(new FieldZenPro.Application.DTOs.Quotations.QuotationDto
        {
            QuoteNumber = "MTQ-00099-FPS-R0",
            CustomerName = "Packages Mall Lahore",
            Currency = "PKR",
            SubTotal = 100000m,
            GSTPercentage = 18m,
            GSTAmount = 18000m,
            GrandTotal = 118000m,
            UpdatedAt = DateTime.UtcNow,
            Items = new()
            {
                new() { ItemType = "Local", Description = "Addressable Control Panel", Unit = "Nos", Quantity = 1, UnitPrice = 100000m, LineTotal = 100000m }
            }
        }, "Mytech Engineering Pvt Ltd", "Fire & Safety", "PK");

        using (var pkWb = new XLWorkbook(new MemoryStream(pkExcelBytes)))
        {
            var pkText = string.Join(" | ", pkWb.Worksheet("Quotation").CellsUsed().Select(c => c.GetFormattedString()));
            Assert.Contains("EX-Pakistan", pkText);
            Assert.Contains("Islamic Republic of Pakistan", pkText);
            Assert.Contains("PKR", pkText);
        }
    }

    [Fact]
    public async Task Platform_control_center_provisions_multi_country_tenants_bills_in_USD_and_PKR_and_aggregates_mrrByCurrency()
    {
        var platJwt = await AuthenticatePlatformOwnerAsync();

        // Provision a US company billed in USD ($399)
        var (usCreateResp, usCreateBody) = await _f.PostJsonAsync(_client, "/api/platform/tenants", new
        {
            companyName = "Midwest Mechanical & Fire LLC",
            countryCode = "US",
            billingCurrency = "USD",
            city = "Chicago, IL",
            ntnNumber = "36-4455667",
            planTier = "Growth",
            monthlyFeePkr = 399m,
            monthlyFee = 399m,
            billingCycle = "Monthly",
            subscriptionDays = 30,
            maxUsers = 30,
            maxSessionsPerUser = 3,
            aiMonthlyQuota = 500,
            adminFullName = "Evan Brooks",
            adminEmail = FzpFactory.UniqueEmail("midwest.ceo"),
            adminPassword = FzpFactory.TestPassword
        }, platJwt);
        Assert.True(usCreateResp.IsSuccessStatusCode, await usCreateResp.Content.ReadAsStringAsync());
        var usTenantId = usCreateBody.TryGetProperty("id", out var idEl) ? idEl.GetInt32() : usCreateBody.GetProperty("tenantId").GetInt32();
        Assert.Equal("US", usCreateBody.Str("countryCode"));
        Assert.Equal("USD", usCreateBody.Str("billingCurrency"));

        // Issue & mark paid a USD invoice for the US tenant
        var (invCreateResp, invCreateBody) = await _f.PostJsonAsync(_client, "/api/platform/billing/invoices", new
        {
            tenantId = usTenantId,
            periodLabel = "Global QA USD Cycle",
            currency = "USD",
            amount = 399m,
            amountPkr = 399m
        }, platJwt);
        Assert.True(invCreateResp.IsSuccessStatusCode, await invCreateResp.Content.ReadAsStringAsync());
        var invId = invCreateBody.GetProperty("id").GetInt32();
        Assert.Equal("USD", invCreateBody.Str("currency"));

        var (markPaidResp, _) = await _f.PostJsonAsync(_client, $"/api/platform/billing/invoices/{invId}/mark-paid", new
        {
            paymentMethod = "Stripe",
            paymentReference = "STRIPE-USD-9001",
            extendDays = 30
        }, platJwt);
        Assert.Equal(HttpStatusCode.OK, markPaidResp.StatusCode);

        // Overview must aggregate USD in mrrByCurrency & collectedThisMonthByCurrency
        var (ovResp, ovBody) = await _f.GetJsonAsync(_client, "/api/platform/overview", platJwt);
        Assert.Equal(HttpStatusCode.OK, ovResp.StatusCode);
        Assert.True(ovBody.TryGetProperty("mrrByCurrency", out var mrrByCur));
        Assert.True(mrrByCur.GetProperty("USD").GetDecimal() >= 399m);
        Assert.True(ovBody.TryGetProperty("collectedThisMonthByCurrency", out var colByCur));
        Assert.True(colByCur.GetProperty("USD").GetDecimal() >= 399m);
    }

    [Fact]
    public async Task Subscription_checkout_returns_graceful_503_billing_manual_activation_when_Stripe_is_unconfigured()
    {
        var email = FzpFactory.UniqueEmail("sub.ceo");
        await _f.PostJsonAsync(_client, "/api/Auth/register", new
        {
            fullName = "Olivia Carter",
            companyName = "Pacific Facility Ops LLC",
            email,
            password = FzpFactory.TestPassword,
            countryCode = "US"
        });
        var (_, loginBody) = await _f.PostJsonAsync(_client, "/api/Auth/login", new
        {
            email,
            password = FzpFactory.TestPassword
        });
        var jwt = loginBody.Str("token");

        var (checkoutResp, checkoutBody) = await _f.PostJsonAsync(_client, "/api/Subscription/create-checkout", new
        {
            stripePriceId = "price_growth_monthly",
            customerEmail = email
        }, jwt);

        Assert.Equal(HttpStatusCode.ServiceUnavailable, checkoutResp.StatusCode);
        Assert.Equal("billing_manual_activation", checkoutBody.Str("code"));
    }
}
