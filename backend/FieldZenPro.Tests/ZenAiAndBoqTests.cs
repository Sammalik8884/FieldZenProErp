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

    [Fact]
    public async Task Salesman_portal_has_full_intelligent_access_to_assigned_modules_and_legacy_zero_quota_tenant_3_style_auto_heals()
    {
        var tenantId = await _f.CreateTenantAsync("Tenant 3 Legacy Resilience & Salesman Portal Co");
        var ceoEmail = FzpFactory.UniqueEmail("t3.ceo");
        var salesEmail = FzpFactory.UniqueEmail("t3.sales");
        var otherSalesEmail = FzpFactory.UniqueEmail("t3.othersales");

        await _f.CreateUserAsync(tenantId, ceoEmail, role: "CEO", fullName: "Tenant 3 CEO");
        var salesId = await _f.CreateUserAsync(tenantId, salesEmail, role: "Salesman", fullName: "Salesman Huzefa");
        var otherSalesId = await _f.CreateUserAsync(tenantId, otherSalesEmail, role: "Salesman", fullName: "Salesman Rival");

        using (var scope = _f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();

            // Simulate legacy Tenant 3 row where AiMonthlyQuota was 0 prior to explicit governance save
            var tenant = await db.Tenants.FirstAsync(t => t.Id == tenantId);
            tenant.AiMonthlyQuota = 0;

            var custOwn = new Customer { TenantId = tenantId, Name = "Packages Industrial", CompanyName = "Packages Industrial" };
            var custRival = new Customer { TenantId = tenantId, Name = "Rival Secret Mill", CompanyName = "Rival Secret Mill" };
            db.Customers.AddRange(custOwn, custRival);
            await db.SaveChangesAsync();

            var siteOwn = new Site { TenantId = tenantId, CustomerId = custOwn.Id, Name = "Packages Boiler Plant", City = "Lahore", Address = "Walton Rd" };
            var siteRival = new Site { TenantId = tenantId, CustomerId = custRival.Id, Name = "Rival Site", City = "Karachi", Address = "SITE Area" };
            db.Sites.AddRange(siteOwn, siteRival);
            await db.SaveChangesAsync();

            var leadOwn = new SalesLead
            {
                TenantId = tenantId,
                LeadNumber = "LD-SALES-901",
                CustomerId = custOwn.Id,
                SiteId = siteOwn.Id,
                SalesmanUserId = salesId,
                Status = LeadStatus.InProgress,
                BOQFileUrl = "https://blob.test/packages-boq.xlsx",
                Notes = "Client requested addressable fire alarm quote"
            };
            var leadRival = new SalesLead
            {
                TenantId = tenantId,
                LeadNumber = "LD-RIVAL-999",
                CustomerId = custRival.Id,
                SiteId = siteRival.Id,
                SalesmanUserId = otherSalesId,
                Status = LeadStatus.New,
                Notes = "Confidential rival lead"
            };
            db.SalesLeads.AddRange(leadOwn, leadRival);
            await db.SaveChangesAsync();

            db.SiteVisits.Add(new SiteVisit
            {
                TenantId = tenantId,
                SalesLeadId = leadOwn.Id,
                VisitNumber = 1,
                StartTime = DateTime.UtcNow.AddHours(-3),
                EndTime = DateTime.UtcNow.AddHours(-2),
                StartLatitude = 31.47,
                StartLongitude = 74.35,
                MeetingNotes = "Walked pump room with chief engineer Tariq"
            });

            db.SalesMeetingReminders.AddRange(
                new SalesMeetingReminder
                {
                    TenantId = tenantId,
                    SalesmanUserId = salesId,
                    SiteName = "Packages Boiler Technical Follow-Up",
                    MeetingDate = DateTime.UtcNow.AddDays(2),
                    IsTimeIncluded = true
                },
                new SalesMeetingReminder
                {
                    TenantId = tenantId,
                    SalesmanUserId = otherSalesId,
                    SiteName = "Rival Private Meeting",
                    MeetingDate = DateTime.UtcNow.AddDays(2),
                    IsTimeIncluded = true
                });

            var releasedArf = new AmountRequestForm
            {
                TenantId = tenantId,
                ArfNumber = "ARF-SALES-501",
                EmployeeName = "Salesman Huzefa",
                EmployeeEmail = salesEmail,
                AdvanceRequested = 20000m,
                AccountsReleasedAmount = 20000m,
                PurposeOfAdvance = "Lahore client visit fuel & toll",
                Status = "Released"
            };
            db.AmountRequestForms.Add(releasedArf);
            await db.SaveChangesAsync();

            db.ArfReturns.Add(new ArfReturn
            {
                TenantId = tenantId,
                AmountRequestFormId = releasedArf.Id,
                ReturnAmount = 4000m,
                ReturnedByEmail = salesEmail,
                Details = "Unused cash returned to accounts"
            });

            db.ApplicationForms.Add(new FieldZenPro.Domain.Entities.HR.ApplicationForm
            {
                TenantId = tenantId,
                ApplicantName = "Salesman Huzefa",
                Designation = "Sales Engineer",
                ApplicationDate = DateTime.UtcNow,
                PhoneNumber = "03001234567",
                EmployeeType = "Permanent",
                Subject = "2-Day Casual Leave Request",
                Description = "Family event",
                Status = "Pending",
                CreatedByUserId = salesId
            });

            db.VehicleTravelForms.Add(new FieldZenPro.Domain.Entities.HR.VehicleTravelForm
            {
                TenantId = tenantId,
                EmployeeName = "Salesman Huzefa",
                EmployeeId = "EMP-S1",
                Contact = "03001234567",
                VehicleName = "Suzuki Cultus",
                RegistrationNumber = "LEB-4455",
                StartReading = 41200,
                EndReading = 41285,
                CurrentDate = DateTime.UtcNow,
                CreatedByUserId = salesId,
                Status = "Approved"
            });

            await db.SaveChangesAsync();
        }

        using var client = _f.CreateClient();
        var ceoToken = await LoginAsync(client, ceoEmail);
        var salesToken = await LoginAsync(client, salesEmail);

        // 1. Legacy 0-quota tenant auto-heals to 5,000 so CEO commands work without error!
        var (ceoStatusResp, ceoStatusBody) = await _f.GetJsonAsync(client, "/api/ai/status", ceoToken);
        Assert.Equal(HttpStatusCode.OK, ceoStatusResp.StatusCode);
        Assert.Equal(5000, ceoStatusBody.GetProperty("monthlyQuota").GetInt32());
        Assert.True(ceoStatusBody.GetProperty("assignedModules").GetArrayLength() >= 10);

        var (ceoChatResp, _) = await _f.PostJsonAsync(client, "/api/ai/chat", new
        {
            message = "Give me our executive company overview",
            currentPath = "/dashboard"
        }, ceoToken);
        Assert.Equal(HttpStatusCode.OK, ceoChatResp.StatusCode);

        // 2. Salesman queries Sales Dashboard, Site Visits & Calendar -> sees full live portal details & ZERO rival leakage!
        var (spResp, spBody) = await _f.PostJsonAsync(client, "/api/ai/chat", new
        {
            message = "Summarize my sales dashboard, site visits, and upcoming calendar meetings",
            currentPath = "/sales/my-dashboard"
        }, salesToken);
        Assert.Equal(HttpStatusCode.OK, spResp.StatusCode);
        var spReply = spBody.Str("reply");
        Assert.Contains("Walked pump room with chief engineer Tariq", spReply);
        Assert.Contains("Packages Boiler Technical Follow-Up", spReply);
        Assert.DoesNotContain("Rival Private Meeting", spReply);
        Assert.DoesNotContain("LD-RIVAL-999", spReply);

        // 3. Salesman queries ARF Returns & Pending Expense Uploads -> sees exact unsettled balance (20,000 - 4,000 = 16,000)!
        var (arfSetResp, arfSetBody) = await _f.PostJsonAsync(client, "/api/ai/chat", new
        {
            message = "Check my ARF returns and pending expense uploads",
            currentPath = "/expenses/pending-arf"
        }, salesToken);
        Assert.Equal(HttpStatusCode.OK, arfSetResp.StatusCode);
        var arfSetReply = arfSetBody.Str("reply");
        Assert.Contains("ARF-SALES-501", arfSetReply);
        Assert.Contains("16,000.00", arfSetReply);
        Assert.Contains("Unused cash returned to accounts", arfSetReply);

        // 4. Salesman queries Application Forms & Vehicle Travel Forms -> sees own leave & 85 km vehicle trip!
        var (formsResp, formsBody) = await _f.PostJsonAsync(client, "/api/ai/chat", new
        {
            message = "Show my leave application forms and vehicle travel forms",
            currentPath = "/vehicle-travel-forms"
        }, salesToken);
        Assert.Equal(HttpStatusCode.OK, formsResp.StatusCode);
        var formsReply = formsBody.Str("reply");
        Assert.Contains("2-Day Casual Leave Request", formsReply);
        Assert.Contains("LEB-4455", formsReply);
        Assert.Contains("85.0 km", formsReply);

        // 5. Salesman creates a new Sales Lead and schedules a Calendar Meeting via Zen AI confirmation!
        var (newLeadResp, newLeadBody) = await _f.PostJsonAsync(client, "/api/ai/chat", new
        {
            message = "create sales lead \"Nishat Textile Mills\""
        }, salesToken);
        Assert.Equal(HttpStatusCode.OK, newLeadResp.StatusCode);
        int leadPropId = newLeadBody.GetProperty("actionProposal").GetProperty("id").GetInt32();
        var (confirmLeadResp, confirmLeadBody) = await _f.PostJsonAsync(client, $"/api/ai/actions/{leadPropId}/confirm", new { }, salesToken);
        Assert.Equal(HttpStatusCode.OK, confirmLeadResp.StatusCode);
        Assert.Equal("Confirmed", confirmLeadBody.Str("status"));

        var (meetResp, meetBody) = await _f.PostJsonAsync(client, "/api/ai/chat", new
        {
            message = "schedule meeting \"Nishat Pump Room Survey\""
        }, salesToken);
        Assert.Equal(HttpStatusCode.OK, meetResp.StatusCode);
        int meetPropId = meetBody.GetProperty("actionProposal").GetProperty("id").GetInt32();
        var (confirmMeetResp, confirmMeetBody) = await _f.PostJsonAsync(client, $"/api/ai/actions/{meetPropId}/confirm", new { }, salesToken);
        Assert.Equal(HttpStatusCode.OK, confirmMeetResp.StatusCode);
        Assert.Equal("Confirmed", confirmMeetBody.Str("status"));
    }

    public static IEnumerable<object[]> TwentyExistingQuotationParityScenarios()
    {
        for (int s = 1; s <= 20; s++)
            yield return new object[] { s };
    }

    private static decimal SimulateFrontendEditorReloadImportedPrice(
        decimal savedUnitPrice,
        decimal savedOriginalPrice,
        decimal quoteExchangeRate,
        string? calcBreakdownJson)
    {
        if (savedOriginalPrice <= 0m)
            return savedUnitPrice;

        decimal fx = quoteExchangeRate > 0m ? quoteExchangeRate : 300m;
        decimal cf = 60m, imp = 13.75m, tr = 2m, pr = 15m;
        if (!string.IsNullOrWhiteSpace(calcBreakdownJson))
        {
            using var doc = JsonDocument.Parse(calcBreakdownJson);
            var root = doc.RootElement;
            if (root.TryGetProperty("exchangeRate", out var fxEl) && fxEl.TryGetDecimal(out var dFx) && dFx > 0m) fx = dFx;
            if (root.TryGetProperty("costFactorPct", out var cfEl) && cfEl.TryGetDecimal(out var dCf)) cf = dCf;
            if (root.TryGetProperty("importationPct", out var imEl) && imEl.TryGetDecimal(out var dIm)) imp = dIm;
            if (root.TryGetProperty("transportationPct", out var trEl) && trEl.TryGetDecimal(out var dTr)) tr = dTr;
            if (root.TryGetProperty("profitPct", out var prEl) && prEl.TryGetDecimal(out var dPr)) pr = dPr;
        }

        decimal costPkr = savedOriginalPrice * fx;
        decimal neg = costPkr * (cf / 100m);
        return neg + (neg * (imp / 100m)) + (neg * (tr / 100m)) + (neg * (pr / 100m));
    }

    [Theory]
    [MemberData(nameof(TwentyExistingQuotationParityScenarios))]
    public async Task Zen_quote_generator_reproduces_existing_quotation_across_20_cross_check_experiments_with_zero_drift(int scenarioId)
    {
        var tenantId = await _f.CreateTenantAsync($"BOQ Parity Scenario {scenarioId} Co");
        var ceoEmail = FzpFactory.UniqueEmail($"parity{scenarioId}");
        await _f.CreateUserAsync(tenantId, ceoEmail, role: "CEO", fullName: $"Parity CEO {scenarioId}");

        int custMainId, custOtherId;
        int pSmokeId, pHeatId, pMcpId, pPanelId, pPipeId, pCableId, pValveId, pExtId;

        using (var scope = _f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var custMain = new Customer { TenantId = tenantId, Name = $"Target Client {scenarioId}", CompanyName = $"Target Client {scenarioId}" };
            var custOther = new Customer { TenantId = tenantId, Name = $"Other Client {scenarioId}", CompanyName = $"Other Client {scenarioId}" };
            db.Customers.AddRange(custMain, custOther);
            await db.SaveChangesAsync();
            custMainId = custMain.Id;
            custOtherId = custOther.Id;

            var catImp = new Category { TenantId = tenantId, Name = "Imported Fire Detection" };
            var catLoc = new Category { TenantId = tenantId, Name = "Local Piping & Cabling" };
            db.Categories.AddRange(catImp, catLoc);
            await db.SaveChangesAsync();

            var pSmoke = new Product { TenantId = tenantId, CategoryId = catImp.Id, Name = "Photoelectric Smoke Detector", ItemCode = "63-1052", Brand = "FIKE", Price = 100m, Type = ProductType.Imported };
            var pHeat = new Product { TenantId = tenantId, CategoryId = catImp.Id, Name = "Rate of Rise Heat Detector", ItemCode = "60-1039", Brand = "FIKE", Price = 92m, Type = ProductType.Imported };
            var pMcp = new Product { TenantId = tenantId, CategoryId = catImp.Id, Name = "Addressable Manual Call Point", ItemCode = "20-1064", Brand = "FIKE", Price = 115m, Type = ProductType.Imported };
            var pPanel = new Product { TenantId = tenantId, CategoryId = catImp.Id, Name = "Cheetah Xi Fire Control Panel", ItemCode = "10-068", Brand = "FIKE", Price = 1850m, Type = ProductType.Imported };
            var pPipe = new Product { TenantId = tenantId, CategoryId = catLoc.Id, Name = "MS Seamless Pipe 50mm Sch40", ItemCode = "MSP-50", Brand = "IIL", Price = 4200m, Type = ProductType.Local };
            var pCable = new Product { TenantId = tenantId, CategoryId = catLoc.Id, Name = "Fire Resistant Cable 2x1.5mm", ItemCode = "FRC-215", Brand = "Pakistan Cables", Price = 38000m, Type = ProductType.Local };
            var pValve = new Product { TenantId = tenantId, CategoryId = catLoc.Id, Name = "UL/FM OS&Y Gate Valve 4 Inch", ItemCode = "GV-100", Brand = "Local Foundry", Price = 65000m, Type = ProductType.Local };
            var pExt = new Product { TenantId = tenantId, CategoryId = catLoc.Id, Name = "DCP Fire Extinguisher 6KG", ItemCode = "DCP-06", Brand = "SafetyFirst", Price = 7500m, Type = ProductType.Local };

            db.Products.AddRange(pSmoke, pHeat, pMcp, pPanel, pPipe, pCable, pValve, pExt);
            await db.SaveChangesAsync();

            pSmokeId = pSmoke.Id;
            pHeatId = pHeat.Id;
            pMcpId = pMcp.Id;
            pPanelId = pPanel.Id;
            pPipeId = pPipe.Id;
            pCableId = pCable.Id;
            pValveId = pValve.Id;
            pExtId = pExt.Id;
        }

        using var client = _f.CreateClient();
        var token = await LoginAsync(client, ceoEmail);

        // Build Scenario-Specific Source Quotation via the real Custom Quotation API (/api/Quotation)
        object sourceQuotePayload;
        string inputMode = "xlsx"; // "xlsx", "text", "chat"
        string customBoqText = string.Empty;
        byte[]? customXlsxBytes = null;

        switch (scenarioId)
        {
            case 1: // Pure Local Supply
                sourceQuotePayload = new
                {
                    customerId = custMainId, currency = "PKR", exchangeRate = 300m, gstPercentage = 18m, quoteMode = "Local",
                    costFactorPct = 60m, importationPct = 13.75m, transportationPct = 2m, profitPct = 15m, localTransportationPct = 2m, localProfitPct = 15m,
                    items = new object[]
                    {
                        new { productId = pPipeId, quantity = 15, itemType = "Local", unit = "Meters", serviceName = "MS Seamless Pipe 50mm Sch40 (Model No: MSP-50) Brand: IIL (by MY TECH)" },
                        new { productId = pCableId, quantity = 4, itemType = "Local", unit = "Rolls", serviceName = "Fire Resistant Cable 2x1.5mm (Model No: FRC-215) Brand: Pakistan Cables (by MY TECH)" },
                        new { productId = pExtId, quantity = 10, itemType = "Local", unit = "Nos", serviceName = "DCP Fire Extinguisher 6KG (Model No: DCP-06) Brand: SafetyFirst (by MY TECH)" }
                    }
                };
                break;

            case 2: // Pure Imported Supply (FX 300)
                sourceQuotePayload = new
                {
                    customerId = custMainId, currency = "PKR", exchangeRate = 300m, gstPercentage = 18m, quoteMode = "Imported",
                    costFactorPct = 60m, importationPct = 13.75m, transportationPct = 2m, profitPct = 15m, localTransportationPct = 2m, localProfitPct = 15m,
                    items = new object[]
                    {
                        new { productId = pPanelId, quantity = 1, itemType = "Imported", unit = "Nos", serviceName = "Cheetah Xi Fire Control Panel (Part No: 10-068) Brand: FIKE (by MY TECH)" },
                        new { productId = pSmokeId, quantity = 24, itemType = "Imported", unit = "Nos", serviceName = "Photoelectric Smoke Detector (Part No: 63-1052) Brand: FIKE (by MY TECH)" },
                        new { productId = pMcpId, quantity = 6, itemType = "Imported", unit = "Nos", serviceName = "Addressable Manual Call Point (Part No: 20-1064) Brand: FIKE (by MY TECH)" }
                    }
                };
                break;

            case 3: // Mixed Imported + Local Supply
                sourceQuotePayload = new
                {
                    customerId = custMainId, currency = "PKR", exchangeRate = 300m, gstPercentage = 18m, quoteMode = "Imported,Local",
                    costFactorPct = 60m, importationPct = 13.75m, transportationPct = 2m, profitPct = 15m, localTransportationPct = 2m, localProfitPct = 15m,
                    items = new object[]
                    {
                        new { productId = pSmokeId, quantity = 18, itemType = "Imported", unit = "Nos", serviceName = "Photoelectric Smoke Detector (Part No: 63-1052) Brand: FIKE (by MY TECH)" },
                        new { productId = pHeatId, quantity = 8, itemType = "Imported", unit = "Nos", serviceName = "Rate of Rise Heat Detector (Part No: 60-1039) Brand: FIKE (by MY TECH)" },
                        new { productId = pCableId, quantity = 5, itemType = "Local", unit = "Rolls", serviceName = "Fire Resistant Cable 2x1.5mm (Model No: FRC-215) Brand: Pakistan Cables (by MY TECH)" },
                        new { productId = pPipeId, quantity = 30, itemType = "Local", unit = "Meters", serviceName = "MS Seamless Pipe 50mm Sch40 (Model No: MSP-50) Brand: IIL (by MY TECH)" }
                    }
                };
                break;

            case 4: // Custom FX 278.50 + Custom CostFactor 55% / Import 15% / Transport 3% / Profit 20%
                sourceQuotePayload = new
                {
                    customerId = custMainId, currency = "PKR", exchangeRate = 278.50m, gstPercentage = 18m, quoteMode = "Imported",
                    costFactorPct = 55m, importationPct = 15m, transportationPct = 3m, profitPct = 20m, localTransportationPct = 2m, localProfitPct = 15m,
                    items = new object[]
                    {
                        new { productId = pPanelId, quantity = 2, itemType = "Imported", unit = "Sets", serviceName = "Cheetah Xi Fire Control Panel (Part No: 10-068) Brand: FIKE (by MY TECH)" },
                        new { productId = pSmokeId, quantity = 35, itemType = "Imported", unit = "Nos", serviceName = "Photoelectric Smoke Detector (Part No: 63-1052) Brand: FIKE (by MY TECH)" }
                    }
                };
                break;

            case 5: // Custom Local Transport 4.5% & Local Profit 18.5% via Pipe BOQ
                inputMode = "text";
                sourceQuotePayload = new
                {
                    customerId = custMainId, currency = "PKR", exchangeRate = 300m, gstPercentage = 18m, quoteMode = "Local",
                    costFactorPct = 60m, importationPct = 13.75m, transportationPct = 2m, profitPct = 15m, localTransportationPct = 4.5m, localProfitPct = 18.5m,
                    items = new object[]
                    {
                        new { productId = pValveId, quantity = 3, itemType = "Local", unit = "Nos", serviceName = "UL/FM OS&Y Gate Valve 4 Inch (Model No: GV-100) Brand: Local Foundry (by MY TECH)" },
                        new { productId = pPipeId, quantity = 50, itemType = "Local", unit = "Meters", serviceName = "MS Seamless Pipe 50mm Sch40 (Model No: MSP-50) Brand: IIL (by MY TECH)" }
                    }
                };
                break;

            case 6: // Standalone Services + Punjab 16% Provincial Tax (0% GST on services!)
                inputMode = "text";
                sourceQuotePayload = new
                {
                    customerId = custMainId, currency = "PKR", exchangeRate = 300m, gstPercentage = 18m, provincialTaxType = "Punjab", provincialTaxPercentage = 16m, quoteMode = "Services",
                    costFactorPct = 60m, importationPct = 13.75m, transportationPct = 2m, profitPct = 15m, localTransportationPct = 2m, localProfitPct = 15m,
                    items = new object[]
                    {
                        new { quantity = 1, itemType = "Service", unit = "Lot", serviceName = "Annual Fire Alarm Loop Testing & Calibration", servicePrice = 85000m },
                        new { quantity = 4, itemType = "Service", unit = "Nos", serviceName = "Quarterly Hydrant Pump Flow Test Visit", servicePrice = 25000m }
                    }
                };
                customBoqText = "Services\n1 | Annual Fire Alarm Loop Testing & Calibration | Lot | 1\n2 | Quarterly Hydrant Pump Flow Test Visit | Nos | 4";
                break;

            case 7: // Mixed Imported Supply (18% GST) + ImportedService (Sindh 13% Provincial Tax)
                inputMode = "text";
                sourceQuotePayload = new
                {
                    customerId = custMainId, currency = "PKR", exchangeRate = 300m, gstPercentage = 18m, provincialTaxType = "Sindh", provincialTaxPercentage = 13m, quoteMode = "Imported,Services",
                    costFactorPct = 60m, importationPct = 13.75m, transportationPct = 2m, profitPct = 15m, localTransportationPct = 2m, localProfitPct = 15m,
                    items = new object[]
                    {
                        new { productId = pPanelId, quantity = 1, itemType = "Imported", unit = "Nos", serviceName = "Cheetah Xi Fire Control Panel (Part No: 10-068) Brand: FIKE (by MY TECH)" },
                        new { productId = pSmokeId, quantity = 20, itemType = "Imported", unit = "Nos", serviceName = "Photoelectric Smoke Detector (Part No: 63-1052) Brand: FIKE (by MY TECH)" },
                        new { quantity = 1, itemType = "ImportedService", unit = "Lot", serviceName = "Panel Programming & Cause-Effect Commissioning", servicePrice = 95000m }
                    }
                };
                customBoqText =
                    "Imported Supply\n" +
                    "1 | Cheetah Xi Fire Control Panel (Part No: 10-068) Brand: FIKE (by MY TECH) | Nos | 1\n" +
                    "2 | Photoelectric Smoke Detector (Part No: 63-1052) Brand: FIKE (by MY TECH) | Nos | 20\n" +
                    "Imported Services\n" +
                    "3 | Panel Programming & Cause-Effect Commissioning | Lot | 1";
                break;

            case 8: // Mixed Local Supply (18% GST) + LocalService (ICT 16% Provincial Tax)
                inputMode = "text";
                sourceQuotePayload = new
                {
                    customerId = custMainId, currency = "PKR", exchangeRate = 300m, gstPercentage = 18m, provincialTaxType = "ICT", provincialTaxPercentage = 16m, quoteMode = "Local,Services",
                    costFactorPct = 60m, importationPct = 13.75m, transportationPct = 2m, profitPct = 15m, localTransportationPct = 2m, localProfitPct = 15m,
                    items = new object[]
                    {
                        new { productId = pPipeId, quantity = 40, itemType = "Local", unit = "Meters", serviceName = "MS Seamless Pipe 50mm Sch40 (Model No: MSP-50) Brand: IIL (by MY TECH)" },
                        new { quantity = 40, itemType = "LocalService", unit = "Meters", serviceName = "Pipe Welding, Painting & Hydro-Testing Labor", servicePrice = 950m }
                    }
                };
                customBoqText =
                    "Local Supply\n" +
                    "1 | MS Seamless Pipe 50mm Sch40 (Model No: MSP-50) Brand: IIL (by MY TECH) | Meters | 40\n" +
                    "Local Services\n" +
                    "2 | Pipe Welding, Painting & Hydro-Testing Labor | Meters | 40";
                break;

            case 9: // Full 4-Section Turnkey Quotation (Imported + Local + ImportedService + LocalService) in Excel with Section Banners!
                sourceQuotePayload = new
                {
                    customerId = custMainId, currency = "PKR", exchangeRate = 290m, gstPercentage = 18m, provincialTaxType = "KPK", provincialTaxPercentage = 15m, quoteMode = "Imported,Local,Services",
                    costFactorPct = 60m, importationPct = 13.75m, transportationPct = 2m, profitPct = 15m, localTransportationPct = 2m, localProfitPct = 15m,
                    items = new object[]
                    {
                        new { productId = pSmokeId, quantity = 12, itemType = "Imported", unit = "Nos", serviceName = "Photoelectric Smoke Detector (Part No: 63-1052) Brand: FIKE (by MY TECH)" },
                        new { productId = pCableId, quantity = 2, itemType = "Local", unit = "Rolls", serviceName = "Fire Resistant Cable 2x1.5mm (Model No: FRC-215) Brand: Pakistan Cables (by MY TECH)" },
                        new { quantity = 12, itemType = "ImportedService", unit = "Nos", serviceName = "Addressable Detector Addressing & Loop Test", servicePrice = 1400m },
                        new { quantity = 2, itemType = "LocalService", unit = "Rolls", serviceName = "Conduit & Fire Cable Pulling Charges", servicePrice = 8500m }
                    }
                };
                {
                    using var wb = new XLWorkbook();
                    var ws = wb.Worksheets.Add("Turnkey BOQ");
                    ws.Cell(1, 1).Value = "Sr. No"; ws.Cell(1, 2).Value = "Item Description"; ws.Cell(1, 3).Value = "Unit"; ws.Cell(1, 4).Value = "Qty";
                    ws.Cell(2, 2).Value = "Imported Supply";
                    ws.Cell(3, 1).Value = "1.1"; ws.Cell(3, 2).Value = "Photoelectric Smoke Detector (Part No: 63-1052) Brand: FIKE (by MY TECH)"; ws.Cell(3, 3).Value = "Nos"; ws.Cell(3, 4).Value = 12;
                    ws.Cell(4, 2).Value = "Local Supply";
                    ws.Cell(5, 1).Value = "2.1"; ws.Cell(5, 2).Value = "Fire Resistant Cable 2x1.5mm (Model No: FRC-215) Brand: Pakistan Cables (by MY TECH)"; ws.Cell(5, 3).Value = "Rolls"; ws.Cell(5, 4).Value = 2;
                    ws.Cell(6, 2).Value = "Imported Services";
                    ws.Cell(7, 1).Value = "3.1"; ws.Cell(7, 2).Value = "Addressable Detector Addressing & Loop Test"; ws.Cell(7, 3).Value = "Nos"; ws.Cell(7, 4).Value = 12;
                    ws.Cell(8, 2).Value = "Local Services";
                    ws.Cell(9, 1).Value = "4.1"; ws.Cell(9, 2).Value = "Conduit & Fire Cable Pulling Charges"; ws.Cell(9, 3).Value = "Rolls"; ws.Cell(9, 4).Value = 2;
                    using var ms = new MemoryStream();
                    wb.SaveAs(ms);
                    customXlsxBytes = ms.ToArray();
                }
                break;

            case 10: // Quotation with Income Tax (4.5%) + GST (18%)
                sourceQuotePayload = new
                {
                    customerId = custMainId, currency = "PKR", exchangeRate = 300m, gstPercentage = 18m, incomeTaxPercentage = 4.5m, quoteMode = "Imported,Local",
                    costFactorPct = 60m, importationPct = 13.75m, transportationPct = 2m, profitPct = 15m, localTransportationPct = 2m, localProfitPct = 15m,
                    items = new object[]
                    {
                        new { productId = pSmokeId, quantity = 10, itemType = "Imported", unit = "Nos", serviceName = "Photoelectric Smoke Detector (Part No: 63-1052) Brand: FIKE (by MY TECH)" },
                        new { productId = pExtId, quantity = 8, itemType = "Local", unit = "Nos", serviceName = "DCP Fire Extinguisher 6KG (Model No: DCP-06) Brand: SafetyFirst (by MY TECH)" }
                    }
                };
                break;

            case 11: // Excel Exported Quotation Table WITH Rate, Amount, Sub-Total, GST @ 18% & Grand Total rows!
                sourceQuotePayload = new
                {
                    customerId = custMainId, currency = "PKR", exchangeRate = 300m, gstPercentage = 18m, quoteMode = "Imported,Local",
                    costFactorPct = 60m, importationPct = 13.75m, transportationPct = 2m, profitPct = 15m, localTransportationPct = 2m, localProfitPct = 15m,
                    items = new object[]
                    {
                        new { productId = pSmokeId, quantity = 10, itemType = "Imported", unit = "Nos", serviceName = "Photoelectric Smoke Detector (Part No: 63-1052) Brand: FIKE (by MY TECH)" },
                        new { productId = pExtId, quantity = 5, itemType = "Local", unit = "Nos", serviceName = "DCP Fire Extinguisher 6KG (Model No: DCP-06) Brand: SafetyFirst (by MY TECH)" }
                    }
                };
                {
                    using var wb = new XLWorkbook();
                    var ws = wb.Worksheets.Add("Quotation Export");
                    ws.Cell(1, 1).Value = "Sr. No"; ws.Cell(1, 2).Value = "Description"; ws.Cell(1, 3).Value = "Unit"; ws.Cell(1, 4).Value = "Qty"; ws.Cell(1, 5).Value = "Unit Rate"; ws.Cell(1, 6).Value = "Amount";
                    ws.Cell(2, 1).Value = "1"; ws.Cell(2, 2).Value = "Photoelectric Smoke Detector (Part No: 63-1052) Brand: FIKE (by MY TECH)"; ws.Cell(2, 3).Value = "Nos"; ws.Cell(2, 4).Value = 10; ws.Cell(2, 5).Value = 23535; ws.Cell(2, 6).Value = 235350;
                    ws.Cell(3, 1).Value = "2"; ws.Cell(3, 2).Value = "DCP Fire Extinguisher 6KG (Model No: DCP-06) Brand: SafetyFirst (by MY TECH)"; ws.Cell(3, 3).Value = "Nos"; ws.Cell(3, 4).Value = 5; ws.Cell(3, 5).Value = 8775; ws.Cell(3, 6).Value = 43875;
                    ws.Cell(4, 2).Value = "Sub Total"; ws.Cell(4, 6).Value = 279225;
                    ws.Cell(5, 2).Value = "GST @ 18%"; ws.Cell(5, 6).Value = 50260.5;
                    ws.Cell(6, 2).Value = "Grand Total"; ws.Cell(6, 6).Value = 329485.5;
                    using var ms = new MemoryStream();
                    wb.SaveAs(ms);
                    customXlsxBytes = ms.ToArray();
                }
                break;

            case 12: // Headerless Pasted Quotation Table with Rate & Amount columns ("1 | Desc | Nos | 12 | 23,535.00 | 282,420.00")
                inputMode = "text";
                sourceQuotePayload = new
                {
                    customerId = custMainId, currency = "PKR", exchangeRate = 300m, gstPercentage = 18m, quoteMode = "Imported,Local",
                    costFactorPct = 60m, importationPct = 13.75m, transportationPct = 2m, profitPct = 15m, localTransportationPct = 2m, localProfitPct = 15m,
                    items = new object[]
                    {
                        new { productId = pSmokeId, quantity = 12, itemType = "Imported", unit = "Nos", serviceName = "Photoelectric Smoke Detector (Part No: 63-1052) Brand: FIKE (by MY TECH)" },
                        new { productId = pPipeId, quantity = 20, itemType = "Local", unit = "Meters", serviceName = "MS Seamless Pipe 50mm Sch40 (Model No: MSP-50) Brand: IIL (by MY TECH)" }
                    }
                };
                customBoqText =
                    "1 | Photoelectric Smoke Detector (Part No: 63-1052) Brand: FIKE (by MY TECH) | Nos | 12 | 23,535.00 | 282,420.00\n" +
                    "2 | MS Seamless Pipe 50mm Sch40 (Model No: MSP-50) Brand: IIL (by MY TECH) | Meters | 20 | 4,914.00 | 98,280.00\n" +
                    "| Sub Total | | | | 380,700.00\n" +
                    "| 18% GST | | | | 68,526.00\n" +
                    "| Grand Total | | | | 449,226.00";
                break;

            case 13: // 4 Distinct FIKE Items All Sharing "Brand: FIKE (by MY TECH)" Boilerplate (Smoke vs Heat vs MCP vs Panel)
                sourceQuotePayload = new
                {
                    customerId = custMainId, currency = "PKR", exchangeRate = 300m, gstPercentage = 18m, quoteMode = "Imported",
                    costFactorPct = 60m, importationPct = 13.75m, transportationPct = 2m, profitPct = 15m, localTransportationPct = 2m, localProfitPct = 15m,
                    items = new object[]
                    {
                        new { productId = pPanelId, quantity = 1, itemType = "Imported", unit = "Nos", serviceName = "Cheetah Xi Fire Control Panel (Part No: 10-068) Brand: FIKE (by MY TECH)" },
                        new { productId = pSmokeId, quantity = 30, itemType = "Imported", unit = "Nos", serviceName = "Photoelectric Smoke Detector (Part No: 63-1052) Brand: FIKE (by MY TECH)" },
                        new { productId = pHeatId, quantity = 14, itemType = "Imported", unit = "Nos", serviceName = "Rate of Rise Heat Detector (Part No: 60-1039) Brand: FIKE (by MY TECH)" },
                        new { productId = pMcpId, quantity = 9, itemType = "Imported", unit = "Nos", serviceName = "Addressable Manual Call Point (Part No: 20-1064) Brand: FIKE (by MY TECH)" }
                    }
                };
                break;

            case 14: // Manual FinalPriceOverride Imported Items (including OriginalPrice == 0 custom Imported item!)
                sourceQuotePayload = new
                {
                    customerId = custMainId, currency = "PKR", exchangeRate = 300m, gstPercentage = 18m, quoteMode = "Imported",
                    costFactorPct = 60m, importationPct = 13.75m, transportationPct = 2m, profitPct = 15m, localTransportationPct = 2m, localProfitPct = 15m,
                    items = new object[]
                    {
                        new { productId = pSmokeId, quantity = 15, itemType = "Imported", unit = "Nos", serviceName = "Photoelectric Smoke Detector (Part No: 63-1052) Brand: FIKE (by MY TECH)", finalPriceOverride = 21500m },
                        new { quantity = 2, itemType = "Imported", unit = "Sets", serviceName = "Custom Aspirating VESDA LaserPlus Scanner Unit", finalPriceOverride = 485000m }
                    }
                };
                break;

            case 15: // Fractional USD List Prices ($33.33, $17.85) x Large Quantities at FX 284.75 (Zero intermediate rounding drift!)
                sourceQuotePayload = new
                {
                    customerId = custMainId, currency = "PKR", exchangeRate = 284.75m, gstPercentage = 18m, quoteMode = "Imported",
                    costFactorPct = 60m, importationPct = 13.75m, transportationPct = 2m, profitPct = 15m, localTransportationPct = 2m, localProfitPct = 15m,
                    items = new object[]
                    {
                        new { quantity = 25, itemType = "Imported", unit = "Nos", serviceName = "Intelligent Detector Base 6-Inch (Part No: 63-1054)", overridePrice = 33.33m },
                        new { quantity = 40, itemType = "Imported", unit = "Nos", serviceName = "Remote LED Indicator Module (Part No: 02-3868)", overridePrice = 17.85m }
                    }
                };
                break;

            case 16: // Custom Engineering Units (Rolls, Meters, Sets, Lot, Rft, Pair)
                sourceQuotePayload = new
                {
                    customerId = custMainId, currency = "PKR", exchangeRate = 300m, gstPercentage = 18m, quoteMode = "Local",
                    costFactorPct = 60m, importationPct = 13.75m, transportationPct = 2m, profitPct = 15m, localTransportationPct = 2m, localProfitPct = 15m,
                    items = new object[]
                    {
                        new { productId = pCableId, quantity = 3, itemType = "Local", unit = "Rolls", serviceName = "Fire Resistant Cable 2x1.5mm (Model No: FRC-215) Brand: Pakistan Cables (by MY TECH)" },
                        new { productId = pPipeId, quantity = 120, itemType = "Local", unit = "Rft", serviceName = "MS Seamless Pipe 50mm Sch40 (Model No: MSP-50) Brand: IIL (by MY TECH)" },
                        new { quantity = 2, itemType = "Local", unit = "Sets", serviceName = "Breeching Inlet Twin Hydrant Cabinet Assembly", overridePrice = 45000m },
                        new { quantity = 6, itemType = "Local", unit = "Pair", serviceName = "Fireman Coupling Brass Adapter 2.5 Inch", overridePrice = 6800m }
                    }
                };
                break;

            case 17: // Same-Customer Negotiated Approved Quote Beats Other Customer's Higher Quote
                // First seed Other Customer's quote with different rates
                await _f.PostJsonAsync(client, "/api/Quotation", new
                {
                    customerId = custOtherId, currency = "PKR", exchangeRate = 300m, gstPercentage = 18m, quoteMode = "Local",
                    costFactorPct = 60m, importationPct = 13.75m, transportationPct = 2m, profitPct = 15m, localTransportationPct = 2m, localProfitPct = 15m,
                    items = new object[]
                    {
                        new { productId = pValveId, quantity = 4, itemType = "Local", unit = "Nos", serviceName = "UL/FM OS&Y Gate Valve 4 Inch (Model No: GV-100) Brand: Local Foundry (by MY TECH)", finalPriceOverride = 99000m }
                    }
                }, token);
                sourceQuotePayload = new
                {
                    customerId = custMainId, currency = "PKR", exchangeRate = 300m, gstPercentage = 18m, quoteMode = "Local",
                    costFactorPct = 60m, importationPct = 13.75m, transportationPct = 2m, profitPct = 15m, localTransportationPct = 2m, localProfitPct = 15m,
                    items = new object[]
                    {
                        new { productId = pValveId, quantity = 4, itemType = "Local", unit = "Nos", serviceName = "UL/FM OS&Y Gate Valve 4 Inch (Model No: GV-100) Brand: Local Foundry (by MY TECH)", finalPriceOverride = 74500m }
                    }
                };
                break;

            case 18: // Latest Revision Quote Overrides Older Draft Quote for Same Customer
                await _f.PostJsonAsync(client, "/api/Quotation", new
                {
                    customerId = custMainId, currency = "PKR", exchangeRate = 300m, gstPercentage = 18m, quoteMode = "Local",
                    costFactorPct = 60m, importationPct = 13.75m, transportationPct = 2m, profitPct = 15m, localTransportationPct = 2m, localProfitPct = 15m,
                    items = new object[]
                    {
                        new { productId = pExtId, quantity = 12, itemType = "Local", unit = "Nos", serviceName = "DCP Fire Extinguisher 6KG (Model No: DCP-06) Brand: SafetyFirst (by MY TECH)", finalPriceOverride = 8100m }
                    }
                }, token);
                await Task.Delay(25);
                sourceQuotePayload = new
                {
                    customerId = custMainId, currency = "PKR", exchangeRate = 300m, gstPercentage = 18m, quoteMode = "Local",
                    costFactorPct = 60m, importationPct = 13.75m, transportationPct = 2m, profitPct = 15m, localTransportationPct = 2m, localProfitPct = 15m,
                    items = new object[]
                    {
                        new { productId = pExtId, quantity = 12, itemType = "Local", unit = "Nos", serviceName = "DCP Fire Extinguisher 6KG (Model No: DCP-06) Brand: SafetyFirst (by MY TECH)", finalPriceOverride = 9250m }
                    }
                };
                break;

            case 19: // Large 8-Item Multi-Discipline Industrial Fire & Hydrant Tender BOQ
                sourceQuotePayload = new
                {
                    customerId = custMainId, currency = "PKR", exchangeRate = 300m, gstPercentage = 18m, quoteMode = "Imported,Local",
                    costFactorPct = 60m, importationPct = 13.75m, transportationPct = 2m, profitPct = 15m, localTransportationPct = 2m, localProfitPct = 15m,
                    items = new object[]
                    {
                        new { productId = pPanelId, quantity = 1, itemType = "Imported", unit = "Nos", serviceName = "Cheetah Xi Fire Control Panel (Part No: 10-068) Brand: FIKE (by MY TECH)" },
                        new { productId = pSmokeId, quantity = 45, itemType = "Imported", unit = "Nos", serviceName = "Photoelectric Smoke Detector (Part No: 63-1052) Brand: FIKE (by MY TECH)" },
                        new { productId = pHeatId, quantity = 16, itemType = "Imported", unit = "Nos", serviceName = "Rate of Rise Heat Detector (Part No: 60-1039) Brand: FIKE (by MY TECH)" },
                        new { productId = pMcpId, quantity = 12, itemType = "Imported", unit = "Nos", serviceName = "Addressable Manual Call Point (Part No: 20-1064) Brand: FIKE (by MY TECH)" },
                        new { productId = pPipeId, quantity = 80, itemType = "Local", unit = "Meters", serviceName = "MS Seamless Pipe 50mm Sch40 (Model No: MSP-50) Brand: IIL (by MY TECH)" },
                        new { productId = pCableId, quantity = 10, itemType = "Local", unit = "Rolls", serviceName = "Fire Resistant Cable 2x1.5mm (Model No: FRC-215) Brand: Pakistan Cables (by MY TECH)" },
                        new { productId = pValveId, quantity = 4, itemType = "Local", unit = "Nos", serviceName = "UL/FM OS&Y Gate Valve 4 Inch (Model No: GV-100) Brand: Local Foundry (by MY TECH)" },
                        new { productId = pExtId, quantity = 20, itemType = "Local", unit = "Nos", serviceName = "DCP Fire Extinguisher 6KG (Model No: DCP-06) Brand: SafetyFirst (by MY TECH)" }
                    }
                };
                break;

            default: // Case 20: Conversational Chat propose_create_draft_quotation -> Confirm Round-Trip!
                inputMode = "chat";
                sourceQuotePayload = new
                {
                    customerId = custMainId, currency = "PKR", exchangeRate = 300m, gstPercentage = 18m, quoteMode = "Imported,Local",
                    costFactorPct = 60m, importationPct = 13.75m, transportationPct = 2m, profitPct = 15m, localTransportationPct = 2m, localProfitPct = 15m,
                    items = new object[]
                    {
                        new { productId = pSmokeId, quantity = 8, itemType = "Imported", unit = "Nos", serviceName = "Photoelectric Smoke Detector (Part No: 63-1052) Brand: FIKE (by MY TECH)" },
                        new { productId = pExtId, quantity = 6, itemType = "Local", unit = "Nos", serviceName = "DCP Fire Extinguisher 6KG (Model No: DCP-06) Brand: SafetyFirst (by MY TECH)" }
                    }
                };
                break;
        }

        // 1. Create the already-present quotation via /api/Quotation
        var (createSrcResp, createSrcBody) = await _f.PostJsonAsync(client, "/api/Quotation", sourceQuotePayload, token);
        Assert.True(createSrcResp.StatusCode == HttpStatusCode.OK || createSrcResp.StatusCode == HttpStatusCode.Created,
            $"Scenario {scenarioId} source creation failed: {createSrcResp.StatusCode}");
        int srcQuoteId = createSrcBody.GetProperty("id").GetInt32();

        // Mark Scenario 17 & 18 source quote Approved so latest/approved priority is exercised realistically
        if (scenarioId == 17 || scenarioId == 18)
        {
            using var scope = _f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var qEntity = await db.Quotations.IgnoreQueryFilters().FirstAsync(q => q.Id == srcQuoteId);
            qEntity.Status = QuotationStatus.Approved;
            await db.SaveChangesAsync();
        }

        var (getSrcResp, srcQuote) = await _f.GetJsonAsync(client, $"/api/Quotation/{srcQuoteId}", token);
        Assert.Equal(HttpStatusCode.OK, getSrcResp.StatusCode);
        var srcItems = srcQuote.GetProperty("items").EnumerateArray().ToList();

        // 2. Build the BOQ from the existing quotation and generate a new quotation via Zen AI!
        int aiQuoteId;
        if (inputMode == "chat")
        {
            var chatLines = string.Join("\n", srcItems.Select((it, idx) =>
                $"{idx + 1} | {it.Str("description")} | {it.Str("unit")} | {it.GetProperty("quantity").GetInt32()}"));
            var (chatResp, chatBody) = await _f.PostJsonAsync(client, "/api/ai/chat", new
            {
                message = $"Create quotation:\n{chatLines}"
            }, token);
            Assert.Equal(HttpStatusCode.OK, chatResp.StatusCode);
            int propId = chatBody.GetProperty("actionProposal").GetProperty("id").GetInt32();
            var (confResp, confBody) = await _f.PostJsonAsync(client, $"/api/ai/actions/{propId}/confirm", new { }, token);
            Assert.Equal(HttpStatusCode.OK, confResp.StatusCode);
            aiQuoteId = confBody.GetProperty("result").GetProperty("id").GetInt32();
        }
        else if (inputMode == "text")
        {
            var boqTextToSend = !string.IsNullOrWhiteSpace(customBoqText)
                ? customBoqText
                : string.Join("\n", srcItems.Select((it, idx) =>
                    $"{idx + 1} | {it.Str("description")} | {it.Str("unit")} | {it.GetProperty("quantity").GetInt32()}"));

            var (boqResp, boqBody) = await _f.PostJsonAsync(client, "/api/ai/boq-text-to-quote", new
            {
                customerId = custMainId,
                boqText = boqTextToSend
            }, token);
            Assert.Equal(HttpStatusCode.OK, boqResp.StatusCode);
            aiQuoteId = boqBody.GetProperty("quotationId").GetInt32();
        }
        else
        {
            var xlsxBytes = customXlsxBytes ?? BuildTestBoqWorkbook(
                srcItems.Select((it, idx) => (
                    $"{idx + 1}",
                    it.Str("description"),
                    string.IsNullOrWhiteSpace(it.Str("unit")) ? "Nos" : it.Str("unit"),
                    it.GetProperty("quantity").GetInt32())).ToArray());

            using var form = new MultipartFormDataContent();
            var fileContent = new ByteArrayContent(xlsxBytes);
            fileContent.Headers.ContentType = new MediaTypeHeaderValue("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
            form.Add(fileContent, "file", $"scenario-{scenarioId}-boq.xlsx");
            form.Add(new StringContent(custMainId.ToString()), "customerId");

            using var req = new HttpRequestMessage(HttpMethod.Post, "/api/ai/boq-to-quote") { Content = form };
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            var uploadResp = await client.SendAsync(req);
            Assert.Equal(HttpStatusCode.OK, uploadResp.StatusCode);
            var uploadJson = JsonDocument.Parse(await uploadResp.Content.ReadAsStringAsync()).RootElement;
            aiQuoteId = uploadJson.GetProperty("quotationId").GetInt32();
        }

        // 3. Fetch Zen AI-generated quotation & cross-check EVERY item, tax, total, and UI editor reload price against source quotation!
        var (getAiResp, aiQuote) = await _f.GetJsonAsync(client, $"/api/Quotation/{aiQuoteId}", token);
        Assert.Equal(HttpStatusCode.OK, getAiResp.StatusCode);
        var aiItems = aiQuote.GetProperty("items").EnumerateArray().ToList();

        Assert.Equal(srcItems.Count, aiItems.Count);
        Assert.Equal(srcQuote.GetProperty("subTotal").GetDecimal(), aiQuote.GetProperty("subTotal").GetDecimal(), 2);
        Assert.Equal(srcQuote.GetProperty("gstAmount").GetDecimal(), aiQuote.GetProperty("gstAmount").GetDecimal(), 2);
        Assert.Equal(srcQuote.GetProperty("incomeTaxAmount").GetDecimal(), aiQuote.GetProperty("incomeTaxAmount").GetDecimal(), 2);
        Assert.Equal(srcQuote.GetProperty("provincialTaxAmount").GetDecimal(), aiQuote.GetProperty("provincialTaxAmount").GetDecimal(), 2);
        Assert.Equal(srcQuote.GetProperty("grandTotal").GetDecimal(), aiQuote.GetProperty("grandTotal").GetDecimal(), 2);

        decimal aiExchangeRate = aiQuote.TryGetProperty("exchangeRate", out var fxProp) && fxProp.ValueKind == JsonValueKind.Number
            ? fxProp.GetDecimal()
            : 300m;
        for (int idx = 0; idx < srcItems.Count; idx++)
        {
            var sIt = srcItems[idx];
            var aIt = aiItems[idx];

            Assert.Equal(sIt.Str("itemType"), aIt.Str("itemType"));
            Assert.Equal(sIt.GetProperty("quantity").GetInt32(), aIt.GetProperty("quantity").GetInt32());
            Assert.Equal(sIt.GetProperty("unitPrice").GetDecimal(), aIt.GetProperty("unitPrice").GetDecimal(), 2);
            Assert.Equal(sIt.GetProperty("lineTotal").GetDecimal(), aIt.GetProperty("lineTotal").GetDecimal(), 2);

            if (aIt.Str("itemType") == "Imported")
            {
                decimal reloadedUiUnitPrice = SimulateFrontendEditorReloadImportedPrice(
                    aIt.GetProperty("unitPrice").GetDecimal(),
                    aIt.GetProperty("originalPrice").GetDecimal(),
                    aiExchangeRate,
                    aIt.TryGetProperty("calculationBreakdown", out var cb) && cb.ValueKind == JsonValueKind.String ? cb.GetString() : null);

                Assert.Equal(sIt.GetProperty("unitPrice").GetDecimal(), reloadedUiUnitPrice, 2);
            }
        }
    }
}
