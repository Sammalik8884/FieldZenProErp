using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Security.Claims;
using System.Text.Json;
using System.Threading.Tasks;
using ClosedXML.Excel;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Entities;
using FieldZenPro.Domain.Entities.CRM;
using FieldZenPro.Domain.Entities.Finance;
using FieldZenPro.Domain.Entities.sales;
using FieldZenPro.Domain.Enums;
using FieldZenPro.Domain.Quotations;
using FieldZenPro.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace FieldZenPro.Tests;

[Collection("api")]
public class ZenAiAndBoqTests
{
    private readonly FzpFactory _f;

    public ZenAiAndBoqTests(FzpFactory factory)
    {
        _f = factory;
    }

    private async Task<string> LoginAsync(HttpClient client, string email)
    {
        var (resp, body) = await _f.PostJsonAsync(client, "/api/Auth/login", new
        {
            email,
            password = FzpFactory.TestPassword
        });
        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        return body.Str("token");
    }

    private static byte[] BuildTestBoqWorkbook(params (string RefNo, string Description, string Unit, int Qty)[] rows)
    {
        using var wb = new XLWorkbook();
        var ws = wb.Worksheets.Add("BOQ");
        ws.Cell(1, 1).Value = "Sr. No";
        ws.Cell(1, 2).Value = "Item Description";
        ws.Cell(1, 3).Value = "Unit";
        ws.Cell(1, 4).Value = "Qty";

        for (int i = 0; i < rows.Length; i++)
        {
            int r = i + 2;
            ws.Cell(r, 1).Value = rows[i].RefNo;
            ws.Cell(r, 2).Value = rows[i].Description;
            ws.Cell(r, 3).Value = rows[i].Unit;
            ws.Cell(r, 4).Value = rows[i].Qty;
        }

        using var ms = new MemoryStream();
        wb.SaveAs(ms);
        return ms.ToArray();
    }

    [Fact]
    public async Task Unconfigured_ai_provider_returns_status_configured_false_and_503_ai_not_configured_on_chat_while_xlsx_boq_still_works()
    {
        var tenantId = await _f.CreateTenantAsync("Unconfigured AI Co");
        var email = FzpFactory.UniqueEmail("unconf");
        await _f.CreateUserAsync(tenantId, email, role: "CEO");

        using var unconfiguredHost = _f.WithWebHostBuilder(builder =>
        {
            builder.ConfigureAppConfiguration((_, cfg) =>
            {
                cfg.AddInMemoryCollection(new Dictionary<string, string?>
                {
                    ["AI:Provider"] = "Gemini",
                    ["AI:ApiKey"] = ""
                });
            });
        });

        using var client = unconfiguredHost.CreateClient();
        var token = await LoginAsync(client, email);

        // 1. Status reports configured=false and boqSpreadsheetReady=true
        var (statusResp, statusBody) = await _f.GetJsonAsync(client, "/api/ai/status", token);
        Assert.Equal(HttpStatusCode.OK, statusResp.StatusCode);
        Assert.False(statusBody.Bool("configured"));
        Assert.True(statusBody.Bool("boqSpreadsheetReady"));
        Assert.False(statusBody.Bool("boqMediaReady"));

        // 2. Chat returns 503 ai_not_configured
        var (chatResp, chatBody) = await _f.PostJsonAsync(client, "/api/ai/chat", new
        {
            message = "Show company overview"
        }, token);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, chatResp.StatusCode);
        Assert.Equal("ai_not_configured", chatBody.Str("code"));

        // 3. Deterministic .xlsx BOQ upload STILL works without an LLM API key!
        var xlsxBytes = BuildTestBoqWorkbook(("1.1", "Portable Fire Extinguisher DCP 6KG", "Nos", 4));
        using var form = new MultipartFormDataContent();
        var fileContent = new ByteArrayContent(xlsxBytes);
        fileContent.Headers.ContentType = new MediaTypeHeaderValue("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        form.Add(fileContent, "file", "unconfigured-boq.xlsx");
        form.Add(new StringContent("Standalone BOQ Customer"), "customerName");

        using var req = new HttpRequestMessage(HttpMethod.Post, "/api/ai/boq-to-quote") { Content = form };
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        var boqResp = await client.SendAsync(req);
        Assert.Equal(HttpStatusCode.OK, boqResp.StatusCode);
        var boqJson = JsonDocument.Parse(await boqResp.Content.ReadAsStringAsync()).RootElement;
        Assert.True(boqJson.GetProperty("quotationId").GetInt32() > 0);
        Assert.Equal(1, boqJson.GetProperty("totalLines").GetInt32());
    }

    [Fact]
    public async Task Chat_queries_company_data_creates_conversation_and_strictly_isolates_tenants_and_permissions()
    {
        var tenantA = await _f.CreateTenantAsync("Zen Alpha Engineering");
        var tenantB = await _f.CreateTenantAsync("Zen Beta Rival Engineering");

        var ceoEmailA = FzpFactory.UniqueEmail("ceoa");
        var techEmailA = FzpFactory.UniqueEmail("techa");
        var ceoEmailB = FzpFactory.UniqueEmail("ceob");

        var ceoIdA = await _f.CreateUserAsync(tenantA, ceoEmailA, role: "CEO", fullName: "Alpha CEO");
        await _f.CreateUserAsync(tenantA, techEmailA, role: "Technician", fullName: "Alpha Tech");
        var ceoIdB = await _f.CreateUserAsync(tenantB, ceoEmailB, role: "CEO", fullName: "Beta CEO");

        using (var scope = _f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();

            var custA = new Customer { TenantId = tenantA, Name = "Alpha Textiles", CompanyName = "Alpha Textiles" };
            var custB = new Customer { TenantId = tenantB, Name = "Beta Pharma", CompanyName = "Beta Pharma" };
            db.Customers.AddRange(custA, custB);
            await db.SaveChangesAsync();

            db.AmountRequestForms.AddRange(
                new AmountRequestForm
                {
                    TenantId = tenantA,
                    ArfNumber = "ARF-ALPHA-701",
                    EmployeeName = "Alpha CEO",
                    EmployeeEmail = ceoEmailA,
                    AdvanceRequested = 45000m,
                    PurposeOfAdvance = "Lahore site cable pulling",
                    Status = "Waiting for CEO Approval"
                },
                new AmountRequestForm
                {
                    TenantId = tenantB,
                    ArfNumber = "ARF-BETA-SECRET-999",
                    EmployeeName = "Beta CEO",
                    EmployeeEmail = ceoEmailB,
                    AdvanceRequested = 910000m,
                    PurposeOfAdvance = "Confidential Beta project",
                    Status = "Waiting for CEO Approval"
                });

            db.Quotations.AddRange(
                new Quotation
                {
                    TenantId = tenantA,
                    CustomerId = custA.Id,
                    QuoteNumber = "QT-ALPHA-001",
                    QuoteHeadline = "Alpha Fire Alarm System",
                    Status = QuotationStatus.Approved,
                    Currency = "PKR",
                    SubTotal = 125000m,
                    GrandTotal = 125000m,
                    CreatedByUserId = ceoIdA,
                    ValidUntil = DateTime.UtcNow.AddDays(30),
                    IssueDate = DateTime.UtcNow,
                    ExpiryDate = DateTime.UtcNow.AddDays(30)
                },
                new Quotation
                {
                    TenantId = tenantB,
                    CustomerId = custB.Id,
                    QuoteNumber = "QT-BETA-SECRET-999",
                    QuoteHeadline = "Beta Secret Quote",
                    Status = QuotationStatus.Approved,
                    Currency = "PKR",
                    SubTotal = 888000m,
                    GrandTotal = 888000m,
                    CreatedByUserId = ceoIdB,
                    ValidUntil = DateTime.UtcNow.AddDays(30),
                    IssueDate = DateTime.UtcNow,
                    ExpiryDate = DateTime.UtcNow.AddDays(30)
                });

            db.SalesInvoices.AddRange(
                new SalesInvoice
                {
                    TenantId = tenantA,
                    InvoiceNumber = "INV-ALPHA-301",
                    CustomerName = "Alpha Textiles",
                    GrandTotal = 250000m,
                    InvoiceDate = DateTime.UtcNow
                },
                new SalesInvoice
                {
                    TenantId = tenantB,
                    InvoiceNumber = "INV-BETA-SECRET-999",
                    CustomerName = "Beta Pharma",
                    GrandTotal = 777000m,
                    InvoiceDate = DateTime.UtcNow
                });

            await db.SaveChangesAsync();
        }

        using var client = _f.CreateClient();
        var tokenCeoA = await LoginAsync(client, ceoEmailA);
        var tokenTechA = await LoginAsync(client, techEmailA);
        var tokenCeoB = await LoginAsync(client, ceoEmailB);

        // Company A CEO queries ARFs, Quotations, and SalesInvoices
        var (chatResp, chatBody) = await _f.PostJsonAsync(client, "/api/ai/chat", new
        {
            message = "Show me our ARFs, quotations, and sales invoices"
        }, tokenCeoA);
        Assert.Equal(HttpStatusCode.OK, chatResp.StatusCode);

        var replyA = chatBody.Str("reply");
        int convIdA = chatBody.GetProperty("conversationId").GetInt32();
        Assert.True(convIdA > 0);
        Assert.Equal(replyA, chatBody.GetProperty("message").Str("content"));
        Assert.True(chatBody.GetProperty("usedThisMonth").GetInt32() >= 1);

        Assert.Contains("ARF-ALPHA-701", replyA);
        Assert.Contains("QT-ALPHA-001", replyA);
        Assert.Contains("INV-ALPHA-301", replyA);

        // Strictly zero cross-tenant leakage from Company B
        Assert.DoesNotContain("ARF-BETA-SECRET-999", replyA);
        Assert.DoesNotContain("QT-BETA-SECRET-999", replyA);
        Assert.DoesNotContain("INV-BETA-SECRET-999", replyA);
        Assert.DoesNotContain("Beta Pharma", replyA);

        // Conversation persisted for CEO A, invisible (404) to CEO B and Technician A
        var (convListA, convListBodyA) = await _f.GetJsonAsync(client, "/api/ai/conversations", tokenCeoA);
        Assert.Equal(HttpStatusCode.OK, convListA.StatusCode);
        Assert.Equal(2, convListBodyA[0].GetProperty("messageCount").GetInt32());

        var (convGetA, convBodyA) = await _f.GetJsonAsync(client, $"/api/ai/conversations/{convIdA}", tokenCeoA);
        Assert.Equal(HttpStatusCode.OK, convGetA.StatusCode);
        Assert.Equal(2, convBodyA.GetProperty("messages").GetArrayLength());

        var (convGetB, _) = await _f.GetJsonAsync(client, $"/api/ai/conversations/{convIdA}", tokenCeoB);
        Assert.Equal(HttpStatusCode.NotFound, convGetB.StatusCode);

        // Unprivileged Technician in Company A WITHOUT supply_quotations.access or accounts.access:
        // 1) Cannot read SalesInvoices
        var (techInvResp, techInvBody) = await _f.PostJsonAsync(client, "/api/ai/chat", new
        {
            message = "Show sales invoices"
        }, tokenTechA);
        Assert.Equal(HttpStatusCode.OK, techInvResp.StatusCode);
        var techInvReply = techInvBody.Str("reply");
        Assert.Contains("Permission denied", techInvReply, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("INV-ALPHA-301", techInvReply);

        // 2) Cannot read CEO A's ARFs
        var (techArfResp, techArfBody) = await _f.PostJsonAsync(client, "/api/ai/chat", new
        {
            message = "Show all ARFs"
        }, tokenTechA);
        Assert.Equal(HttpStatusCode.OK, techArfResp.StatusCode);
        var techArfReply = techArfBody.Str("reply");
        Assert.DoesNotContain("ARF-ALPHA-701", techArfReply);
    }

    [Fact]
    public async Task Write_proposal_requires_explicit_confirm_and_is_blocked_under_readonly_impersonation()
    {
        var tenantId = await _f.CreateTenantAsync("Zen Action Guard Co");
        var ceoEmail = FzpFactory.UniqueEmail("actceo");
        var ceoUserId = await _f.CreateUserAsync(tenantId, ceoEmail, role: "CEO", fullName: "Action CEO");

        using var client = _f.CreateClient();
        var ceoToken = await LoginAsync(client, ceoEmail);

        const string targetCompany = "Indus Engineering Lahore";

        // 1. Ask Zen to create a customer -> creates Pending proposal ONLY
        var (chatResp, chatBody) = await _f.PostJsonAsync(client, "/api/ai/chat", new
        {
            message = $"create customer \"{targetCompany}\""
        }, ceoToken);
        Assert.Equal(HttpStatusCode.OK, chatResp.StatusCode);

        var proposal = chatBody.GetProperty("actionProposal");
        int proposalId = proposal.GetProperty("id").GetInt32();
        Assert.Equal("CREATE_CUSTOMER", proposal.Str("actionType"));
        Assert.Equal("Pending", proposal.Str("status"));
        Assert.Equal(proposalId, chatBody.GetProperty("message").GetProperty("proposal").GetProperty("id").GetInt32());

        // Verify Customer does NOT exist in DB before confirmation
        using (var scope = _f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            bool existsWhilePending = await db.Customers.IgnoreQueryFilters()
                .AnyAsync(c => c.TenantId == tenantId && (c.CompanyName == targetCompany || c.Name == targetCompany));
            Assert.False(existsWhilePending);
        }

        // 2. Read-only impersonation token MUST be blocked with 403 impersonation_readonly
        string readOnlyImpersonationJwt;
        using (var scope = _f.Services.CreateScope())
        {
            var tokens = scope.ServiceProvider.GetRequiredService<ITokenService>();
            readOnlyImpersonationJwt = tokens.CreateAccessToken(new[]
            {
                new Claim(ClaimTypes.NameIdentifier, ceoUserId),
                new Claim(ClaimTypes.Email, ceoEmail),
                new Claim(ClaimTypes.Role, "CEO"),
                new Claim("TenantId", tenantId.ToString()),
                new Claim("impersonationReadOnly", "true")
            }, TimeSpan.FromMinutes(15));
        }

        var (roChatResp, roChatBody) = await _f.PostJsonAsync(client, "/api/ai/chat", new
        {
            message = "Hello"
        }, readOnlyImpersonationJwt);
        Assert.Equal(HttpStatusCode.Forbidden, roChatResp.StatusCode);
        Assert.Equal("impersonation_readonly", roChatBody.Str("code"));

        var (roConfirmResp, roConfirmBody) = await _f.PostJsonAsync(
            client,
            $"/api/ai/actions/{proposalId}/confirm",
            new { },
            readOnlyImpersonationJwt);
        Assert.Equal(HttpStatusCode.Forbidden, roConfirmResp.StatusCode);
        Assert.Equal("impersonation_readonly", roConfirmBody.Str("code"));

        // 3. Explicit confirmation by the real CEO executes the write and marks Confirmed
        var (confirmResp, confirmBody) = await _f.PostJsonAsync(
            client,
            $"/api/ai/actions/{proposalId}/confirm",
            new { },
            ceoToken);
        Assert.Equal(HttpStatusCode.OK, confirmResp.StatusCode);
        Assert.Equal("Confirmed", confirmBody.Str("status"));

        using (var scope = _f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var createdCustomer = await db.Customers.IgnoreQueryFilters()
                .FirstOrDefaultAsync(c => c.TenantId == tenantId && c.CompanyName == targetCompany);
            Assert.NotNull(createdCustomer);
        }
    }

    [Fact]
    public async Task Boq_xlsx_upload_matches_historical_customer_quote_prices_and_catalog_with_zero_cross_tenant_price_leak()
    {
        var tenantA = await _f.CreateTenantAsync("BOQ Pricing Co A");
        var tenantB = await _f.CreateTenantAsync("BOQ Rival Co B");

        var ceoEmailA = FzpFactory.UniqueEmail("boqa");
        var ceoIdA = await _f.CreateUserAsync(tenantA, ceoEmailA, role: "CEO");
        var ceoEmailB = FzpFactory.UniqueEmail("boqb");
        var ceoIdB = await _f.CreateUserAsync(tenantB, ceoEmailB, role: "CEO");

        int engroId;
        int catalogProdId;

        using (var scope = _f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();

            var engro = new Customer { TenantId = tenantA, Name = "Engro Foods", CompanyName = "Engro Foods" };
            var lucky = new Customer { TenantId = tenantA, Name = "Lucky Cement", CompanyName = "Lucky Cement" };
            var rivalCust = new Customer { TenantId = tenantB, Name = "Rival Client", CompanyName = "Rival Client" };
            db.Customers.AddRange(engro, lucky, rivalCust);
            await db.SaveChangesAsync();
            engroId = engro.Id;

            var catA = new Category { TenantId = tenantA, Name = "Fire Alarm Devices" };
            db.Categories.Add(catA);
            await db.SaveChangesAsync();

            var catalogProd = new Product
            {
                TenantId = tenantA,
                CategoryId = catA.Id,
                Name = "Manual Call Point Weatherproof",
                Description = "Manual Call Point Weatherproof IP67",
                ItemCode = "MCP-WP-01",
                Price = 6000m
            };
            db.Products.Add(catalogProd);
            await db.SaveChangesAsync();
            catalogProdId = catalogProd.Id;

            // Historical quote 1 in Company A: Engro Foods @ PKR 18,500
            var quoteEngro = new Quotation
            {
                TenantId = tenantA,
                CustomerId = engro.Id,
                QuoteNumber = "QT-ENGRO-HIST-01",
                Status = QuotationStatus.Approved,
                Currency = "PKR",
                CreatedByUserId = ceoIdA,
                CreatedAt = DateTime.UtcNow.AddDays(-20),
                ValidUntil = DateTime.UtcNow.AddDays(10),
                IssueDate = DateTime.UtcNow.AddDays(-20),
                ExpiryDate = DateTime.UtcNow.AddDays(10),
                SubTotal = 185000m,
                GrandTotal = 185000m,
                Items = new List<QuotationItem>
                {
                    new QuotationItem
                    {
                        TenantId = tenantA,
                        Description = "Addressable Photoelectric Smoke Detector",
                        Quantity = 10,
                        Unit = "Nos",
                        UnitPrice = 18500m,
                        OriginalPrice = 18500m,
                        LineTotal = 185000m,
                        ItemType = ItemType.Local
                    }
                }
            };

            // Historical quote 2 in Company A: Lucky Cement @ PKR 21,000 for the SAME item
            var quoteLucky = new Quotation
            {
                TenantId = tenantA,
                CustomerId = lucky.Id,
                QuoteNumber = "QT-LUCKY-HIST-02",
                Status = QuotationStatus.Approved,
                Currency = "PKR",
                CreatedByUserId = ceoIdA,
                CreatedAt = DateTime.UtcNow.AddDays(-5),
                ValidUntil = DateTime.UtcNow.AddDays(25),
                IssueDate = DateTime.UtcNow.AddDays(-5),
                ExpiryDate = DateTime.UtcNow.AddDays(25),
                SubTotal = 210000m,
                GrandTotal = 210000m,
                Items = new List<QuotationItem>
                {
                    new QuotationItem
                    {
                        TenantId = tenantA,
                        Description = "Addressable Photoelectric Smoke Detector",
                        Quantity = 10,
                        Unit = "Nos",
                        UnitPrice = 21000m,
                        OriginalPrice = 21000m,
                        LineTotal = 210000m,
                        ItemType = ItemType.Local
                    }
                }
            };

            // Historical quote in Company B: "Unmatched Secret Siren" @ PKR 99,999 (MUST NEVER LEAK TO COMPANY A!)
            var quoteCompanyB = new Quotation
            {
                TenantId = tenantB,
                CustomerId = rivalCust.Id,
                QuoteNumber = "QT-B-SECRET-99",
                Status = QuotationStatus.Approved,
                Currency = "PKR",
                CreatedByUserId = ceoIdB,
                CreatedAt = DateTime.UtcNow.AddDays(-2),
                ValidUntil = DateTime.UtcNow.AddDays(28),
                IssueDate = DateTime.UtcNow.AddDays(-2),
                ExpiryDate = DateTime.UtcNow.AddDays(28),
                SubTotal = 199998m,
                GrandTotal = 199998m,
                Items = new List<QuotationItem>
                {
                    new QuotationItem
                    {
                        TenantId = tenantB,
                        Description = "Unmatched Secret Siren",
                        Quantity = 2,
                        Unit = "Nos",
                        UnitPrice = 99999m,
                        OriginalPrice = 99999m,
                        LineTotal = 199998m,
                        ItemType = ItemType.Local
                    }
                }
            };

            db.Quotations.AddRange(quoteEngro, quoteLucky, quoteCompanyB);
            await db.SaveChangesAsync();
        }

        var xlsxBytes = BuildTestBoqWorkbook(
            ("1", "Addressable Photoelectric Smoke Detector", "Nos", 10),
            ("2", "Manual Call Point Weatherproof", "Nos", 5),
            ("3", "Unmatched Secret Siren", "Nos", 2));

        using var client = _f.CreateClient();
        var tokenA = await LoginAsync(client, ceoEmailA);

        using var form = new MultipartFormDataContent();
        var fileContent = new ByteArrayContent(xlsxBytes);
        fileContent.Headers.ContentType = new MediaTypeHeaderValue("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        form.Add(fileContent, "file", "engro-plant-boq.xlsx");
        form.Add(new StringContent(engroId.ToString()), "customerId");
        form.Add(new StringContent("Engro Sahiwal Fire Alarm Expansion"), "quoteHeadline");

        using var uploadReq = new HttpRequestMessage(HttpMethod.Post, "/api/ai/boq-to-quote") { Content = form };
        uploadReq.Headers.Authorization = new AuthenticationHeaderValue("Bearer", tokenA);
        var uploadResp = await client.SendAsync(uploadReq);
        Assert.Equal(HttpStatusCode.OK, uploadResp.StatusCode);

        var body = JsonDocument.Parse(await uploadResp.Content.ReadAsStringAsync()).RootElement;
        int quotationId = body.GetProperty("quotationId").GetInt32();
        Assert.True(quotationId > 0);
        Assert.Equal("Engro Foods", body.Str("customerName"));
        Assert.Equal($"/quotations/edit/{quotationId}", body.Str("editPath"));
        Assert.Equal(3, body.GetProperty("totalLines").GetInt32());
        Assert.Equal(1, body.GetProperty("historicalMatchedCount").GetInt32());
        Assert.Equal(1, body.GetProperty("catalogMatchedCount").GetInt32());
        Assert.Equal(1, body.GetProperty("unmatchedCount").GetInt32());

        var items = body.GetProperty("items").EnumerateArray().ToList();
        Assert.Equal(3, items.Count);

        // Row 1: HistoricalCustomerQuote @ PKR 18,500 (Engro's rate beats Lucky Cement's PKR 21,000!)
        Assert.Equal("HistoricalCustomerQuote", items[0].Str("matchSource"));
        Assert.Equal("Addressable Photoelectric Smoke Detector", items[0].Str("boqDescription"));
        Assert.Equal("Addressable Photoelectric Smoke Detector", items[0].Str("matchedDescription"));
        Assert.Equal(18500m, items[0].GetProperty("unitPrice").GetDecimal());
        Assert.Equal(185000m, items[0].GetProperty("lineTotal").GetDecimal());
        Assert.Equal("QT-ENGRO-HIST-01", items[0].Str("sourceReference"));

        // Row 2: ProductCatalog match
        Assert.Equal("ProductCatalog", items[1].Str("matchSource"));
        Assert.Equal(catalogProdId, items[1].GetProperty("productId").GetInt32());
        Assert.True(items[1].GetProperty("unitPrice").GetDecimal() >= 6000m);

        // Row 3: UnmatchedReviewRequired @ PKR 0 (Company B's PKR 99,999 NEVER leaked!)
        Assert.Equal("UnmatchedReviewRequired", items[2].Str("matchSource"));
        Assert.Equal(0m, items[2].GetProperty("unitPrice").GetDecimal());
        Assert.Equal(0m, items[2].GetProperty("lineTotal").GetDecimal());

        // Persisted draft quotation is retrievable via GET /api/Quotation/{quotationId}
        var (quoteGetResp, quoteGetBody) = await _f.GetJsonAsync(client, $"/api/Quotation/{quotationId}", tokenA);
        Assert.Equal(HttpStatusCode.OK, quoteGetResp.StatusCode);
        Assert.Equal("Draft", quoteGetBody.Str("status"));
        Assert.Equal(3, quoteGetBody.GetProperty("items").GetArrayLength());
    }

    [Fact]
    public async Task Ai_monthly_quota_enforced_with_429()
    {
        var tenantId = await _f.CreateTenantAsync("Quota Limited Co");
        using (var scope = _f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var tenant = await db.Tenants.FirstAsync(t => t.Id == tenantId);
            tenant.AiMonthlyQuota = 1;
            await db.SaveChangesAsync();
        }

        var email = FzpFactory.UniqueEmail("quota");
        await _f.CreateUserAsync(tenantId, email, role: "CEO");

        using var client = _f.CreateClient();
        var token = await LoginAsync(client, email);

        // 1st chat request succeeds (1 / 1)
        var (firstResp, _) = await _f.PostJsonAsync(client, "/api/ai/chat", new
        {
            message = "Give me a company overview"
        }, token);
        Assert.Equal(HttpStatusCode.OK, firstResp.StatusCode);

        // 2nd chat request is rejected with 429 ai_quota_exceeded
        var (secondResp, secondBody) = await _f.PostJsonAsync(client, "/api/ai/chat", new
        {
            message = "Give me another company overview"
        }, token);
        Assert.Equal(HttpStatusCode.TooManyRequests, secondResp.StatusCode);
        Assert.Equal("ai_quota_exceeded", secondBody.Str("code"));
    }

    [Fact]
    public async Task Boq_text_to_quote_and_proposal_cancellation_and_conversation_deletion_work_end_to_end()
    {
        var tenantId = await _f.CreateTenantAsync("BOQ Text Co");
        var email = FzpFactory.UniqueEmail("boqtxt");
        await _f.CreateUserAsync(tenantId, email, role: "CEO");

        using var client = _f.CreateClient();
        var token = await LoginAsync(client, email);

        var (boqResp, boqBody) = await _f.PostJsonAsync(client, "/api/ai/boq-text-to-quote", new
        {
            customerName = "Packages Mall Lahore",
            quoteHeadline = "Quick Text BOQ",
            boqText = "1.1 | Addressable Heat Detector | Nos | 8\n10x Fire Alarm Sounder Strobe"
        }, token);
        Assert.Equal(HttpStatusCode.OK, boqResp.StatusCode);
        Assert.Equal(2, boqBody.GetProperty("totalLines").GetInt32());
        Assert.Equal("Packages Mall Lahore", boqBody.Str("customerName"));

        // Propose ARF -> Cancel proposal -> Delete conversation
        var (chatResp, chatBody) = await _f.PostJsonAsync(client, "/api/ai/chat", new
        {
            message = "create arf 25000 \"Site diesel generator fuel\""
        }, token);
        Assert.Equal(HttpStatusCode.OK, chatResp.StatusCode);

        int convId = chatBody.GetProperty("conversationId").GetInt32();
        int propId = chatBody.GetProperty("actionProposal").GetProperty("id").GetInt32();

        var (cancelResp, cancelBody) = await _f.PostJsonAsync(client, $"/api/ai/actions/{propId}/cancel", new { }, token);
        Assert.Equal(HttpStatusCode.OK, cancelResp.StatusCode);
        Assert.Equal("Cancelled", cancelBody.Str("status"));

        using var delReq = new HttpRequestMessage(HttpMethod.Delete, $"/api/ai/conversations/{convId}");
        delReq.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        var delResp = await client.SendAsync(delReq);
        Assert.Equal(HttpStatusCode.OK, delResp.StatusCode);

        var (afterDelResp, _) = await _f.GetJsonAsync(client, $"/api/ai/conversations/{convId}", token);
        Assert.Equal(HttpStatusCode.NotFound, afterDelResp.StatusCode);
    }

    [Fact]
    public async Task Role_based_zen_ai_enforces_ceo_salesman_estimator_scopes_and_ceo_governance_limits()
    {
        var tenantId = await _f.CreateTenantAsync("Zen RBAC Governance Engineering");
        var ceoEmail = FzpFactory.UniqueEmail("rbac.ceo");
        var salesAEmail = FzpFactory.UniqueEmail("rbac.salesa");
        var salesBEmail = FzpFactory.UniqueEmail("rbac.salesb");
        var estEmail = FzpFactory.UniqueEmail("rbac.est");

        var ceoId = await _f.CreateUserAsync(tenantId, ceoEmail, role: "CEO", fullName: "Chief Executive");
        var salesAId = await _f.CreateUserAsync(tenantId, salesAEmail, role: "Salesman", fullName: "Salesman Alpha");
        var salesBId = await _f.CreateUserAsync(tenantId, salesBEmail, role: "Salesman", fullName: "Salesman Bravo");
        var estId = await _f.CreateUserAsync(tenantId, estEmail, role: "Estimation", fullName: "Lead Estimator");

        using (var scope = _f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();

            var custA = new Customer { TenantId = tenantId, Name = "Alpha Solar Mills", CompanyName = "Alpha Solar Mills" };
            var custB = new Customer { TenantId = tenantId, Name = "Bravo Private Refinery", CompanyName = "Bravo Private Refinery" };
            db.Customers.AddRange(custA, custB);
            await db.SaveChangesAsync();

            var siteA = new Site { TenantId = tenantId, CustomerId = custA.Id, Name = "Alpha Plant Site", City = "Lahore", Address = "Industrial Zone" };
            var siteB = new Site { TenantId = tenantId, CustomerId = custB.Id, Name = "Bravo Refinery Site", City = "Karachi", Address = "Port Qasim" };
            db.Sites.AddRange(siteA, siteB);
            await db.SaveChangesAsync();

            var quoteA = new Quotation
            {
                TenantId = tenantId,
                CustomerId = custA.Id,
                SiteId = siteA.Id,
                QuoteNumber = "QT-SALES-A-101",
                QuoteHeadline = "Alpha Fire Hydrant Supply",
                Status = QuotationStatus.Approved,
                Currency = "PKR",
                SubTotal = 180000m,
                GrandTotal = 180000m,
                CreatedByUserId = salesAId,
                ValidUntil = DateTime.UtcNow.AddDays(30),
                IssueDate = DateTime.UtcNow,
                ExpiryDate = DateTime.UtcNow.AddDays(30)
            };
            var quoteB = new Quotation
            {
                TenantId = tenantId,
                CustomerId = custB.Id,
                SiteId = siteB.Id,
                QuoteNumber = "QT-SALES-B-SECRET-202",
                QuoteHeadline = "Bravo Confidential Suppression",
                Status = QuotationStatus.Approved,
                Currency = "PKR",
                SubTotal = 950000m,
                GrandTotal = 950000m,
                CreatedByUserId = salesBId,
                ValidUntil = DateTime.UtcNow.AddDays(30),
                IssueDate = DateTime.UtcNow,
                ExpiryDate = DateTime.UtcNow.AddDays(30)
            };
            db.Quotations.AddRange(quoteA, quoteB);
            await db.SaveChangesAsync();

            db.SalesLeads.AddRange(
                new SalesLead
                {
                    TenantId = tenantId,
                    LeadNumber = "LD-ALPHA-01",
                    CustomerId = custA.Id,
                    SiteId = siteA.Id,
                    SalesmanUserId = salesAId,
                    QuotationId = quoteA.Id,
                    Status = LeadStatus.New
                },
                new SalesLead
                {
                    TenantId = tenantId,
                    LeadNumber = "LD-BRAVO-SECRET-02",
                    CustomerId = custB.Id,
                    SiteId = siteB.Id,
                    SalesmanUserId = salesBId,
                    QuotationId = quoteB.Id,
                    Status = LeadStatus.New
                });

            db.SalesInvoices.Add(new SalesInvoice
            {
                TenantId = tenantId,
                InvoiceNumber = "INV-CEO-ONLY-900",
                CustomerName = "Bravo Private Refinery",
                GrandTotal = 1200000m,
                InvoiceDate = DateTime.UtcNow
            });

            db.Cheques.Add(new Cheque
            {
                TenantId = tenantId,
                ChequeNumber = "CHQ-TREASURY-555",
                BankName = "Meezan Corporate",
                AccountName = "HQ Treasury",
                AccountNumber = "00112233",
                InitialAmount = 500000m,
                IsActive = true
            });

            db.ProcurementRequests.Add(new FieldZenPro.Domain.Entities.Procurement.ProcurementRequest
            {
                TenantId = tenantId,
                ProcurementNumber = "PR-SECRET-777",
                SupervisorName = "Site Eng",
                SupervisorEmail = "eng@test.local",
                Status = "PendingPDApproval"
            });

            await db.SaveChangesAsync();
        }

        using var client = _f.CreateClient();
        var tokenCeo = await LoginAsync(client, ceoEmail);
        var tokenSalesA = await LoginAsync(client, salesAEmail);
        var tokenEst = await LoginAsync(client, estEmail);

        // 1. Salesman A ONLY sees their own leads, customers, and quotes — NEVER Salesman B's, Invoices, Cheques, or Procurement!
        var (salesResp, salesBody) = await _f.PostJsonAsync(client, "/api/ai/chat", new
        {
            message = "Show my leads, customers, quotations, sales invoices, cheques, and procurement"
        }, tokenSalesA);
        Assert.Equal(HttpStatusCode.OK, salesResp.StatusCode);
        var salesReply = salesBody.Str("reply");
        Assert.Contains("LD-ALPHA-01", salesReply);
        Assert.Contains("Alpha Solar Mills", salesReply);
        Assert.Contains("QT-SALES-A-101", salesReply);
        Assert.DoesNotContain("LD-BRAVO-SECRET-02", salesReply);
        Assert.DoesNotContain("Bravo Private Refinery", salesReply);
        Assert.DoesNotContain("QT-SALES-B-SECRET-202", salesReply);
        Assert.DoesNotContain("INV-CEO-ONLY-900", salesReply);
        Assert.DoesNotContain("CHQ-TREASURY-555", salesReply);
        Assert.DoesNotContain("PR-SECRET-777", salesReply);
        Assert.Contains("Permission denied", salesReply, StringComparison.OrdinalIgnoreCase);

        // 2. Estimation Engineer CAN search historical quotations & leads for BOQ pricing, but CANNOT access SalesInvoices, Cheques, Procurement, or Create Customer!
        var (estResp, estBody) = await _f.PostJsonAsync(client, "/api/ai/chat", new
        {
            message = "Show quotations, sales invoices, cheques, and procurement"
        }, tokenEst);
        Assert.Equal(HttpStatusCode.OK, estResp.StatusCode);
        var estReply = estBody.Str("reply");
        Assert.Contains("QT-SALES-A-101", estReply);
        Assert.Contains("QT-SALES-B-SECRET-202", estReply);
        Assert.DoesNotContain("INV-CEO-ONLY-900", estReply);
        Assert.DoesNotContain("CHQ-TREASURY-555", estReply);
        Assert.DoesNotContain("PR-SECRET-777", estReply);
        Assert.Contains("Permission denied", estReply, StringComparison.OrdinalIgnoreCase);

        var (estCreateCustResp, estCreateCustBody) = await _f.PostJsonAsync(client, "/api/ai/chat", new
        {
            message = "create customer \"Unauthorized Estimator Client\""
        }, tokenEst);
        Assert.Equal(HttpStatusCode.OK, estCreateCustResp.StatusCode);
        Assert.Contains("Permission denied", estCreateCustBody.Str("reply"), StringComparison.OrdinalIgnoreCase);

        // 3. Non-CEO roles get 403 Forbidden on /api/ai/governance
        var (salesGovGet, _) = await _f.GetJsonAsync(client, "/api/ai/governance", tokenSalesA);
        Assert.Equal(HttpStatusCode.Forbidden, salesGovGet.StatusCode);

        using var estPutReq = new HttpRequestMessage(HttpMethod.Put, "/api/ai/governance")
        {
            Content = System.Net.Http.Json.JsonContent.Create(new
            {
                aiEnabled = true,
                companyMonthlyQuota = 9999,
                salesmanMonthlyLimit = 999,
                estimationMonthlyLimit = 999,
                otherStaffMonthlyLimit = 999
            })
        };
        estPutReq.Headers.Authorization = new AuthenticationHeaderValue("Bearer", tokenEst);
        var estPutResp = await client.SendAsync(estPutReq);
        Assert.Equal(HttpStatusCode.Forbidden, estPutResp.StatusCode);

        // 4. CEO sees EVERYTHING (Invoices, Cheques, Procurement, Quotations, Leads) and controls Role Monthly AI Limits!
        var (ceoAllResp, ceoAllBody) = await _f.PostJsonAsync(client, "/api/ai/chat", new
        {
            message = "Show leads, quotations, sales invoices, cheques, and procurement"
        }, tokenCeo);
        Assert.Equal(HttpStatusCode.OK, ceoAllResp.StatusCode);
        var ceoAllReply = ceoAllBody.Str("reply");
        Assert.Contains("INV-CEO-ONLY-900", ceoAllReply);
        Assert.Contains("CHQ-TREASURY-555", ceoAllReply);
        Assert.Contains("PR-SECRET-777", ceoAllReply);
        Assert.Contains("QT-SALES-B-SECRET-202", ceoAllReply);

        // CEO caps Salesman role at 1 monthly request (Salesman A has already used 1 request above!)
        using var ceoPutReq = new HttpRequestMessage(HttpMethod.Put, "/api/ai/governance")
        {
            Content = System.Net.Http.Json.JsonContent.Create(new
            {
                aiEnabled = true,
                companyMonthlyQuota = 500,
                salesmanMonthlyLimit = 1,
                estimationMonthlyLimit = 200,
                otherStaffMonthlyLimit = 75
            })
        };
        ceoPutReq.Headers.Authorization = new AuthenticationHeaderValue("Bearer", tokenCeo);
        var ceoPutResp = await client.SendAsync(ceoPutReq);
        Assert.Equal(HttpStatusCode.OK, ceoPutResp.StatusCode);

        // Salesman A's next request is immediately blocked with 429 ai_role_limit_exceeded!
        var (salesCappedResp, salesCappedBody) = await _f.PostJsonAsync(client, "/api/ai/chat", new
        {
            message = "Show my leads"
        }, tokenSalesA);
        Assert.Equal(HttpStatusCode.TooManyRequests, salesCappedResp.StatusCode);
        Assert.Equal("ai_role_limit_exceeded", salesCappedBody.Str("code"));

        // Meanwhile CEO is still completely unrestricted up to company quota!
        var (ceoStillOkResp, _) = await _f.PostJsonAsync(client, "/api/ai/chat", new
        {
            message = "Show cheques"
        }, tokenCeo);
        Assert.Equal(HttpStatusCode.OK, ceoStillOkResp.StatusCode);
    }

    [Fact]
    public async Task Zen_quote_generator_works_with_zero_history_using_exact_local_and_imported_catalog_math_taxes_autofill_and_highlights_missing_items()
    {
        var tenantId = await _f.CreateTenantAsync("Zero History Local Imported Co");
        var ceoEmail = FzpFactory.UniqueEmail("zerohist.ceo");
        await _f.CreateUserAsync(tenantId, ceoEmail, role: "CEO", fullName: "Zero History CEO");

        int localProdId;
        int importedProdId;

        using (var scope = _f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var cat = new Category { TenantId = tenantId, Name = "Fire Alarm & Conduit" };
            db.Categories.Add(cat);
            await db.SaveChangesAsync();

            // 1. Local catalog product: PKR 5,000 base -> +2% local transport +15% local profit = PKR 5,850.00
            var localProd = new Product
            {
                TenantId = tenantId,
                CategoryId = cat.Id,
                Name = "GI Conduit Pipe 25mm",
                Description = "Heavy duty GI Conduit Pipe 25mm",
                ItemCode = "GICP-25",
                Brand = "Local Steel",
                Price = 5000m,
                Type = ProductType.Local
            };

            // 2. Imported FIKE catalog product: USD 100 list -> * 300 FX * 60% CostFactor * (1 + 13.75% + 2% + 15%) = PKR 23,535.00
            var importedProd = new Product
            {
                TenantId = tenantId,
                CategoryId = cat.Id,
                Name = "Photoelectric Smoke Detector",
                Description = "Intelligent Photoelectric Smoke Detector",
                ItemCode = "63-1052",
                Brand = "FIKE",
                Price = 100m,
                PriceAED = 367m,
                Type = ProductType.Local // Even if legacy row left Type=Local, FIKE / PriceAED must be recognized as Imported!
            };

            db.Products.AddRange(localProd, importedProd);
            await db.SaveChangesAsync();
            localProdId = localProd.Id;
            importedProdId = importedProd.Id;
        }

        using var client = _f.CreateClient();
        var token = await LoginAsync(client, ceoEmail);

        // PART A: BOQ -> Quote with ZERO customer history and ZERO past quotations!
        var (boqResp, boqBody) = await _f.PostJsonAsync(client, "/api/ai/boq-text-to-quote", new
        {
            boqText =
                "1.1 | Photoelectric Smoke Detector 63-1052 | Nos | 2\n" +
                "1.2 | GI Conduit Pipe 25mm | Nos | 4\n" +
                "1.3 | Explosion Proof UV/IR Flame Sensor | Nos | 3"
        }, token);
        Assert.Equal(HttpStatusCode.OK, boqResp.StatusCode);

        Assert.Equal(3, boqBody.GetProperty("totalLines").GetInt32());
        Assert.Equal(0, boqBody.GetProperty("historicalMatchedCount").GetInt32());
        Assert.Equal(2, boqBody.GetProperty("catalogMatchedCount").GetInt32());
        Assert.Equal(1, boqBody.GetProperty("unmatchedCount").GetInt32());

        var unmatchedArr = boqBody.GetProperty("unmatchedItems").EnumerateArray().Select(x => x.GetString()).ToList();
        Assert.Single(unmatchedArr);
        Assert.Equal("Explosion Proof UV/IR Flame Sensor", unmatchedArr[0]);

        // Exact Custom Quote math:
        // Imported: 2 * 23,535 = 47,070
        // Local:    4 *  5,850 = 23,400
        // Missing:  3 *      0 =      0
        // SubTotal = 70,470 | GST (18%) = 12,684.60 | GrandTotal = 83,154.60
        Assert.Equal(70470m, boqBody.GetProperty("subTotal").GetDecimal());
        Assert.Equal(18m, boqBody.GetProperty("gstPercentage").GetDecimal());
        Assert.Equal(12684.60m, boqBody.GetProperty("gstAmount").GetDecimal());
        Assert.Equal(83154.60m, boqBody.GetProperty("grandTotal").GetDecimal());

        int quoteId = boqBody.GetProperty("quotationId").GetInt32();
        var (getQuoteResp, quoteBody) = await _f.GetJsonAsync(client, $"/api/Quotation/{quoteId}", token);
        Assert.Equal(HttpStatusCode.OK, getQuoteResp.StatusCode);
        Assert.Equal("Imported,Local", quoteBody.Str("quoteMode"));
        Assert.Equal(18m, quoteBody.GetProperty("gstPercentage").GetDecimal());

        var savedItems = quoteBody.GetProperty("items").EnumerateArray().ToList();
        Assert.Equal(3, savedItems.Count);

        // Item 1: Imported FIKE auto-filled identically to formatCatalogProductQuoteName!
        Assert.Equal(importedProdId, savedItems[0].GetProperty("productId").GetInt32());
        Assert.Equal("Imported", savedItems[0].Str("itemType"));
        Assert.Equal("Photoelectric Smoke Detector (Part No: 63-1052) Brand: FIKE (by MY TECH)", savedItems[0].Str("serviceName"));
        Assert.Equal(23535m, savedItems[0].GetProperty("unitPrice").GetDecimal());

        // Item 2: Local product auto-filled identically to formatCatalogProductQuoteName!
        Assert.Equal(localProdId, savedItems[1].GetProperty("productId").GetInt32());
        Assert.Equal("Local", savedItems[1].Str("itemType"));
        Assert.Equal("GI Conduit Pipe 25mm (Model No: GICP-25) Brand: Local Steel (by MY TECH)", savedItems[1].Str("serviceName"));
        Assert.Equal(5850m, savedItems[1].GetProperty("unitPrice").GetDecimal());

        // Item 3: Missing item flagged for highlighting in Draft Quotation editor!
        Assert.Equal(0, savedItems[2].GetProperty("productId").GetInt32());
        Assert.Equal("Explosion Proof UV/IR Flame Sensor", savedItems[2].Str("serviceName"));
        Assert.Equal(0m, savedItems[2].GetProperty("unitPrice").GetDecimal());
        Assert.Contains("NOT IN DATABASE", savedItems[2].Str("remarks"), StringComparison.OrdinalIgnoreCase);

        // PART B: Conversational Chat Quote Proposal -> Confirm also works with zero history & highlights missing items!
        var (chatResp, chatBody) = await _f.PostJsonAsync(client, "/api/ai/chat", new
        {
            message = "Create quotation:\n1 | Photoelectric Smoke Detector 63-1052 | Nos | 2\n2 | Special Subsea Beacon | Nos | 1"
        }, token);
        Assert.Equal(HttpStatusCode.OK, chatResp.StatusCode);
        Assert.Contains("Special Subsea Beacon", chatBody.Str("reply"));

        int proposalId = chatBody.GetProperty("actionProposal").GetProperty("id").GetInt32();
        var (confirmResp, confirmBody) = await _f.PostJsonAsync(client, $"/api/ai/actions/{proposalId}/confirm", new { }, token);
        Assert.Equal(HttpStatusCode.OK, confirmResp.StatusCode);
        Assert.Equal("Confirmed", confirmBody.Str("status"));
        var confirmResult = confirmBody.GetProperty("result");
        Assert.Equal(1, confirmResult.GetProperty("unmatchedCount").GetInt32());
    }

    [Fact]
    public async Task Ceo_can_ask_which_worker_performed_best_and_query_every_erp_module_while_non_ceo_roles_are_strictly_blocked()
    {
        var tenantId = await _f.CreateTenantAsync("Omniscient CEO Engineering");
        var ceoEmail = FzpFactory.UniqueEmail("omniceo");
        var engEmail = FzpFactory.UniqueEmail("bilal.eng");
        var salesEmail = FzpFactory.UniqueEmail("huzefa.sales");
        var pdEmail = FzpFactory.UniqueEmail("director.pd");

        var ceoId = await _f.CreateUserAsync(tenantId, ceoEmail, role: "CEO", fullName: "Usama CEO");
        var engId = await _f.CreateUserAsync(tenantId, engEmail, role: "Engineer", fullName: "Bilal Tariq");
        var salesId = await _f.CreateUserAsync(tenantId, salesEmail, role: "Salesman", fullName: "Muhammad Huzefa");
        await _f.CreateUserAsync(tenantId, pdEmail, role: "Project Director", fullName: "Kamran Director");

        using (var scope = _f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var now = DateTime.UtcNow;

            var customer = new Customer
            {
                TenantId = tenantId,
                Name = "Packages Mall Industrial",
                CompanyName = "Packages Mall Industrial",
                Email = "ops@packages.test",
                Phone = "03001112233",
                Address = "Walton Road Lahore"
            };
            db.Customers.Add(customer);
            await db.SaveChangesAsync();

            var site = new Site
            {
                TenantId = tenantId,
                CustomerId = customer.Id,
                Name = "Packages Mall Tower B",
                Address = "Walton Road Lahore",
                City = "Lahore"
            };
            db.Sites.Add(site);
            await db.SaveChangesAsync();

            // 1. Seed Bilal Tariq (Top Worker across Work Orders, TimeLogs, DPRs, Technical Handover, Spot Check & Safety ToolBox Talk)
            for (int i = 1; i <= 4; i++)
            {
                var wo = new WorkOrder
                {
                    TenantId = tenantId,
                    CustomerId = customer.Id,
                    SiteId = site.Id,
                    TechnicianId = engId,
                    JobNumber = $"WO-CEO-{i:D3}",
                    Description = $"Fire Pump Commissioning Phase {i}",
                    Status = WorkOrderStatus.Completed,
                    ScheduledDate = now.AddDays(-15 * i),
                    CompletedDate = now.AddDays(-15 * i + 1),
                    CreatedAt = now.AddDays(-16 * i),
                    UpdatedAt = now.AddDays(-15 * i + 1)
                };
                db.WorkOrders.Add(wo);
                await db.SaveChangesAsync();

                db.TimeLogs.Add(new FieldZenPro.Domain.Entities.System.TimeLog
                {
                    TenantId = tenantId,
                    WorkOrderId = wo.Id,
                    TechnicianId = engId,
                    CheckInTime = now.AddDays(-15 * i).AddHours(9),
                    CheckOutTime = now.AddDays(-15 * i).AddHours(17),
                    HourlyRate = 1200m,
                    TotalCost = 9600m
                });
            }

            var dpr = new DailyProgressReport
            {
                TenantId = tenantId,
                SiteId = site.Id,
                Date = now.AddDays(-10),
                SiteInCharge = "Bilal Tariq",
                SiteOpeningTime = "08:30",
                SiteClosingTime = "17:30",
                TotalWorkers = 8,
                NextDayActivityPlan = "Hydrostatic testing Zone 3",
                CreatedByUserId = engId,
                CreatedAt = now.AddDays(-10)
            };
            db.DailyProgressReports.Add(dpr);
            await db.SaveChangesAsync();

            db.DprEmployees.Add(new DprEmployee
            {
                TenantId = tenantId,
                DailyProgressReportId = dpr.Id,
                EmployeeName = "Bilal Tariq",
                InTime = "08:30",
                OutTime = "17:30",
                OverTime = "2h",
                CreatedAt = now.AddDays(-10)
            });

            db.ProjectTechnicalHandovers.Add(new ProjectTechnicalHandover
            {
                TenantId = tenantId,
                SiteId = site.Id,
                CustomerId = customer.Id,
                CreatedByUserId = engId,
                CreatedAt = now.AddDays(-8)
            });

            db.ProjectSpotCheckSites.Add(new ProjectSpotCheckSite
            {
                TenantId = tenantId,
                SiteId = site.Id,
                CreatedByUserId = engId,
                CreatedAt = now.AddDays(-7)
            });

            db.ToolBoxTalks.Add(new ToolBoxTalk
            {
                TenantId = tenantId,
                SiteId = site.Id,
                DocumentNo = "TBT-2026-091",
                FormNo = "HSE-01",
                Date = now.AddDays(-6),
                Time = "08:45",
                TbtPerformedBy = "Bilal Tariq",
                Subject = "Confined Space & Hot Work Safety",
                JobSupervisorName = "Bilal Tariq",
                CreatedAt = now.AddDays(-6)
            });

            // 2. Seed Muhammad Huzefa (Salesman: Approved Quotation + Sales Lead + Client Site Visit)
            var quote = new Quotation
            {
                TenantId = tenantId,
                CustomerId = customer.Id,
                SiteId = site.Id,
                QuoteNumber = "MT-2026-CEO-001",
                QuoteHeadline = "Addressable Fire Detection Expansion",
                Status = QuotationStatus.Approved,
                SubTotal = 450000m,
                GSTPercentage = 18m,
                GSTAmount = 81000m,
                GrandTotal = 531000m,
                Currency = "PKR",
                CreatedByUserId = salesId,
                CreatedAt = now.AddDays(-20),
                IssueDate = now.AddDays(-20),
                ValidUntil = now.AddDays(10),
                ExpiryDate = now.AddDays(10)
            };
            db.Quotations.Add(quote);
            await db.SaveChangesAsync();

            var lead = new SalesLead
            {
                TenantId = tenantId,
                CustomerId = customer.Id,
                SiteId = site.Id,
                SalesmanUserId = salesId,
                LeadNumber = "SL-CEO-01",
                Status = LeadStatus.Closed,
                BOQFileUrl = "https://blob.test/boq.xlsx",
                QuotationId = quote.Id,
                Notes = "Won expansion BOQ",
                CreatedAt = now.AddDays(-25)
            };
            db.SalesLeads.Add(lead);
            await db.SaveChangesAsync();

            db.SiteVisits.Add(new SiteVisit
            {
                TenantId = tenantId,
                SalesLeadId = lead.Id,
                VisitNumber = 1,
                MeetingNotes = "Completed full riser walkdown with facility director",
                CreatedAt = now.AddDays(-24)
            });

            // 3. Seed HR Directory, Payslip, HRM Voucher, Contract, Asset, Supply Quotation, Bank Account & Audit Log
            db.EmployeeInfos.Add(new FieldZenPro.Domain.Entities.HR.EmployeeInfo
            {
                TenantId = tenantId,
                EmployeeNumber = "EMP-701",
                EmployeeName = "Bilal Tariq",
                EmploymentType = "Permanent Employee",
                Designation = "Senior Lead Project Engineer",
                GrossSalary = "185000",
                EmailAddress = engEmail,
                CreatedByUserId = ceoId,
                IsActive = true
            });

            db.Payslips.Add(new FieldZenPro.Domain.Entities.HR.Payslip
            {
                TenantId = tenantId,
                UserId = engId,
                PeriodStart = now.AddDays(-30),
                PeriodEnd = now.AddDays(-1),
                BaseSalaryAmount = 185000m,
                TotalBonuses = 25000m,
                TotalPenalties = 0m,
                NetPay = 210000m,
                Status = FieldZenPro.Domain.Entities.HR.PayslipStatus.Paid
            });

            db.HrmFinancialVouchers.Add(new HrmFinancialVoucher
            {
                TenantId = tenantId,
                VoucherNumber = "JV-HRM-2026-12",
                IdempotencyKey = $"idem-{Guid.NewGuid():N}",
                EventType = "PAYROLL_RUN_FINALIZED",
                HrmCompanyId = 1,
                HrmReferenceCode = "PAY-DEC-2026",
                SummaryDescription = "December 2026 Statutory Payroll Posting",
                GrossAmount = 940000m,
                NetPayableAmount = 865000m,
                TotalDebit = 940000m,
                TotalCredit = 940000m,
                PaymentStatus = "DisbursedAndReconciled"
            });

            db.Contracts.Add(new Contract
            {
                TenantId = tenantId,
                CustomerId = customer.Id,
                Title = "Annual Fire Protection Preventive AMC",
                StartDate = now.AddMonths(-2),
                EndDate = now.AddMonths(10),
                VisitFrequencyMonths = 3,
                ContractValue = 1200000m,
                IsActive = true
            });

            db.Assets.Add(new Asset
            {
                TenantId = tenantId,
                SiteId = site.Id,
                Name = "UL/FM Diesel Fire Pump Set 750 GPM",
                SerialNumber = "SN-FP-750-99",
                Brand = "Clarke / Patterson",
                Model = "DFP-750",
                AssetType = AssetType.FireExtinguisher,
                Status = AssetStatus.Active,
                ManufacturingDate = now.AddYears(-1),
                ExpiryDate = now.AddYears(4)
            });

            db.SupplyQuotations.Add(new SupplyQuotation
            {
                TenantId = tenantId,
                QuoteNumber = "SQ-2026-880",
                QuoteDate = now.AddDays(-5),
                HeaderCompany = "Packages Mall Industrial",
                QuotationFor = "FM-200 Cylinder Refill & Actuators",
                NetTotal = 300000m,
                TaxPercentage = 18m,
                TaxAmount = 54000m,
                GrandTotal = 354000m,
                CreatedByUserId = salesId,
                ApprovedBy = "Usama CEO"
            });

            db.BankAccounts.Add(new BankAccount
            {
                TenantId = tenantId,
                BankName = "Meezan Bank Corporate",
                AccountTitle = "Omniscient CEO Engineering Pvt Ltd",
                AccountNumber = "02010105558881",
                IsDefault = true
            });

            db.AuditLogs.Add(new AuditLog
            {
                TenantId = tenantId,
                UserId = engId,
                EntityName = "ProjectTechnicalHandover",
                EntityId = 1,
                Action = "Created",
                Details = "Submitted signed fire pump technical handover for Tower B",
                Timestamp = now.AddDays(-8)
            });

            await db.SaveChangesAsync();
        }

        using var client = _f.CreateClient();
        var ceoToken = await LoginAsync(client, ceoEmail);
        var salesToken = await LoginAsync(client, salesEmail);
        var pdToken = await LoginAsync(client, pdEmail);

        // A. CEO asks exact question: "I want to know my which worker performs best work in last 6 months?"
        var (perfResp, perfBody) = await _f.PostJsonAsync(client, "/api/ai/chat", new
        {
            message = "I want to know my which worker performs best work in last 6 months?"
        }, ceoToken);
        Assert.Equal(HttpStatusCode.OK, perfResp.StatusCode);
        var perfReply = perfBody.Str("reply");
        Assert.Contains("Best Performing Worker: Bilal Tariq", perfReply);
        Assert.Contains("Muhammad Huzefa", perfReply);
        Assert.Contains("4 completed work order(s)", perfReply);

        // B. CEO queries HR/Payroll/HRM Vouchers, DPRs/Handovers/Spot Checks, Contracts/Assets/HSE, Supply Quotations/Banks & Audit Logs
        var (hrResp, hrBody) = await _f.PostJsonAsync(client, "/api/ai/chat", new
        {
            message = "Show employee directory, payslips, and HRM vouchers"
        }, ceoToken);
        Assert.Equal(HttpStatusCode.OK, hrResp.StatusCode);
        Assert.Contains("Senior Lead Project Engineer", hrBody.Str("reply"));
        Assert.Contains("185000", hrBody.Str("reply"));
        Assert.Contains("JV-HRM-2026-12", hrBody.Str("reply"));

        var (projResp, projBody) = await _f.PostJsonAsync(client, "/api/ai/chat", new
        {
            message = "Show daily progress reports, technical handovers, and spot checks"
        }, ceoToken);
        Assert.Equal(HttpStatusCode.OK, projResp.StatusCode);
        Assert.Contains("Packages Mall Tower B", projBody.Str("reply"));
        Assert.Contains("Bilal Tariq", projBody.Str("reply"));

        var (hseResp, hseBody) = await _f.PostJsonAsync(client, "/api/ai/chat", new
        {
            message = "Show active contracts, installed assets, and toolbox talk records"
        }, ceoToken);
        Assert.Equal(HttpStatusCode.OK, hseResp.StatusCode);
        Assert.Contains("Annual Fire Protection Preventive AMC", hseBody.Str("reply"));
        Assert.Contains("SN-FP-750-99", hseBody.Str("reply"));
        Assert.Contains("TBT-2026-091", hseBody.Str("reply"));

        var (finResp, finBody) = await _f.PostJsonAsync(client, "/api/ai/chat", new
        {
            message = "Show supply quotations and bank account ledger"
        }, ceoToken);
        Assert.Equal(HttpStatusCode.OK, finResp.StatusCode);
        Assert.Contains("SQ-2026-880", finBody.Str("reply"));
        Assert.Contains("Meezan Bank Corporate", finBody.Str("reply"));

        var (audResp, audBody) = await _f.PostJsonAsync(client, "/api/ai/chat", new
        {
            message = "Show recent audit logs and system health"
        }, ceoToken);
        Assert.Equal(HttpStatusCode.OK, audResp.StatusCode);
        Assert.Contains("ProjectTechnicalHandover", audBody.Str("reply"));

        // C. STRICT CEO-ONLY ISOLATION: Neither Salesman NOR Project Director can access CEO-only worker rankings, HR/salaries, or audit logs!
        foreach (var nonCeoToken in new[] { salesToken, pdToken })
        {
            var (denyPerfResp, denyPerfBody) = await _f.PostJsonAsync(client, "/api/ai/chat", new
            {
                message = "I want to know my which worker performs best work in last 6 months?"
            }, nonCeoToken);
            Assert.Equal(HttpStatusCode.OK, denyPerfResp.StatusCode);
            Assert.Contains("Permission denied: Only the CEO", denyPerfBody.Str("reply"));
            Assert.DoesNotContain("Best Performing Worker: Bilal Tariq", denyPerfBody.Str("reply"));

            var (denyHrResp, denyHrBody) = await _f.PostJsonAsync(client, "/api/ai/chat", new
            {
                message = "Show employee directory, payslips, and HRM vouchers"
            }, nonCeoToken);
            Assert.Equal(HttpStatusCode.OK, denyHrResp.StatusCode);
            Assert.Contains("Permission denied: Only the CEO", denyHrBody.Str("reply"));
            Assert.DoesNotContain("185000", denyHrBody.Str("reply"));
            Assert.DoesNotContain("JV-HRM-2026-12", denyHrBody.Str("reply"));
        }
    }
}
