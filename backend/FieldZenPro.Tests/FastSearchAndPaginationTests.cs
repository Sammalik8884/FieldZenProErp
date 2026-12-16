using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text.Json;
using System.Threading.Tasks;
using FieldZenPro.Domain.Entities;
using FieldZenPro.Domain.Entities.CRM;
using FieldZenPro.Domain.Entities.Finance;
using FieldZenPro.Domain.Entities.HR;
using FieldZenPro.Domain.Entities.Procurement;
using FieldZenPro.Domain.Entities.sales;
using FieldZenPro.Domain.Enums;
using FieldZenPro.Domain.Quotations;
using FieldZenPro.Infrastructure.Persistence;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace FieldZenPro.Tests;

[Collection("api")]
public class FastSearchAndPaginationTests
{
    private readonly FzpFactory _f;

    public FastSearchAndPaginationTests(FzpFactory factory) => _f = factory;

    private async Task<string> LoginAsync(HttpClient client, string email)
    {
        var (_, body) = await _f.PostJsonAsync(client, "/api/Auth/login", new { email, password = FzpFactory.TestPassword });
        return body.Str("token");
    }

    [Fact]
    public async Task Search_returns_matching_entities_for_current_tenant_and_zero_leaks_from_sibling_tenant()
    {
        var tenantA = await _f.CreateTenantAsync("Search Co A");
        var tenantB = await _f.CreateTenantAsync("Search Co B");
        var key = "SRCH" + Guid.NewGuid().ToString("N")[..8];

        using (var scope = _f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();

            var custA = new Customer { TenantId = tenantA, Name = $"{key}-AlphaCust", CompanyName = $"{key}-AlphaCust Pvt Ltd", Email = $"alpha.{key}@a.local" };
            var custB = new Customer { TenantId = tenantB, Name = $"{key}-BetaCust", CompanyName = $"{key}-BetaCust Pvt Ltd", Email = $"beta.{key}@b.local" };
            var catA = new Category { TenantId = tenantA, Name = $"CatA-{key}" };
            var catB = new Category { TenantId = tenantB, Name = $"CatB-{key}" };
            db.AddRange(custA, custB, catA, catB);
            await db.SaveChangesAsync();

            db.AddRange(
                new Product { TenantId = tenantA, CategoryId = catA.Id, Name = $"{key}-AlphaValve", ItemCode = $"SKU-A-{key}", Brand = "AlphaBrand", Price = 1500m },
                new Product { TenantId = tenantB, CategoryId = catB.Id, Name = $"{key}-BetaValve", ItemCode = $"SKU-B-{key}", Brand = "BetaBrand", Price = 2500m },
                new Quotation
                {
                    TenantId = tenantA,
                    CustomerId = custA.Id,
                    QuoteNumber = $"{key}-QT-ALPHA",
                    QuoteHeadline = $"{key} Alpha Fire Alarm",
                    Status = QuotationStatus.Draft,
                    IssueDate = DateTime.UtcNow,
                    ExpiryDate = DateTime.UtcNow.AddDays(30),
                    ValidUntil = DateTime.UtcNow.AddDays(30)
                },
                new Quotation
                {
                    TenantId = tenantB,
                    CustomerId = custB.Id,
                    QuoteNumber = $"{key}-QT-BETA",
                    QuoteHeadline = $"{key} Beta Fire Alarm",
                    Status = QuotationStatus.Draft,
                    IssueDate = DateTime.UtcNow,
                    ExpiryDate = DateTime.UtcNow.AddDays(30),
                    ValidUntil = DateTime.UtcNow.AddDays(30)
                },
                new AmountRequestForm
                {
                    TenantId = tenantA,
                    ArfNumber = $"{key}-ARF-ALPHA",
                    EmployeeName = "Alpha Engineer",
                    EmployeeEmail = "eng@a.local",
                    PurposeOfAdvance = $"{key} Alpha Site Mobilization",
                    AdvanceRequested = 25000m,
                    Status = "Waiting for Director Approval"
                },
                new AmountRequestForm
                {
                    TenantId = tenantB,
                    ArfNumber = $"{key}-ARF-BETA",
                    EmployeeName = "Beta Engineer",
                    EmployeeEmail = "eng@b.local",
                    PurposeOfAdvance = $"{key} Beta Site Mobilization",
                    AdvanceRequested = 40000m,
                    Status = "Waiting for Director Approval"
                },
                new WorkOrder
                {
                    TenantId = tenantA,
                    CustomerId = custA.Id,
                    JobNumber = $"{key}-WO-ALPHA",
                    Description = $"{key} Alpha Pump Servicing",
                    Status = WorkOrderStatus.Created,
                    ScheduledDate = DateTime.UtcNow,
                    CreatedAt = DateTime.UtcNow
                },
                new WorkOrder
                {
                    TenantId = tenantB,
                    CustomerId = custB.Id,
                    JobNumber = $"{key}-WO-BETA",
                    Description = $"{key} Beta Pump Servicing",
                    Status = WorkOrderStatus.Created,
                    ScheduledDate = DateTime.UtcNow,
                    CreatedAt = DateTime.UtcNow
                },
                new SupplyQuotation
                {
                    TenantId = tenantA,
                    QuoteNumber = $"{key}-SQ-ALPHA",
                    HeaderCompany = "Alpha Supply Client",
                    QuotationFor = $"{key} Sprinklers",
                    QuoteDate = DateTime.UtcNow
                },
                new SupplyQuotation
                {
                    TenantId = tenantB,
                    QuoteNumber = $"{key}-SQ-BETA",
                    HeaderCompany = "Beta Supply Client",
                    QuotationFor = $"{key} Sprinklers",
                    QuoteDate = DateTime.UtcNow
                },
                new SalesInvoice
                {
                    TenantId = tenantA,
                    InvoiceNumber = $"{key}-SI-ALPHA",
                    CustomerName = "Alpha Tax Buyer",
                    InvoiceDate = DateTime.UtcNow
                },
                new SalesInvoice
                {
                    TenantId = tenantB,
                    InvoiceNumber = $"{key}-SI-BETA",
                    CustomerName = "Beta Tax Buyer",
                    InvoiceDate = DateTime.UtcNow
                },
                new EmployeeInfo
                {
                    TenantId = tenantA,
                    EmployeeNumber = $"EMP-A-{key}",
                    EmployeeName = $"{key} Alpha Staff",
                    Designation = "Lead Engineer"
                }
            );
            await db.SaveChangesAsync();
        }

        var ceoAEmail = FzpFactory.UniqueEmail("search.ceoa");
        var techAEmail = FzpFactory.UniqueEmail("search.techa");
        var ceoBEmail = FzpFactory.UniqueEmail("search.ceob");

        await _f.CreateUserAsync(tenantA, ceoAEmail, role: "CEO", fullName: $"{key} Alpha CEO");
        await _f.CreateUserAsync(tenantA, techAEmail, role: "Technician", fullName: "Tech User A");
        await _f.CreateUserAsync(tenantB, ceoBEmail, role: "CEO", fullName: $"{key} Beta CEO");

        var client = _f.CreateClient();
        var ceoAToken = await LoginAsync(client, ceoAEmail);
        var techAToken = await LoginAsync(client, techAEmail);
        var ceoBToken = await LoginAsync(client, ceoBEmail);

        // Empty query returns empty array cleanly
        var (emptyResp, emptyBody) = await _f.GetJsonAsync(client, "/api/Search?q=   ", ceoAToken);
        Assert.Equal(HttpStatusCode.OK, emptyResp.StatusCode);
        Assert.Equal(JsonValueKind.Array, emptyBody.ValueKind);
        Assert.Equal(0, emptyBody.GetArrayLength());

        // Company A CEO sees all Company A entity types (including capability-gated Supply Quotation & Sales Invoice) and zero Company B leaks
        var (respA, bodyA) = await _f.GetJsonAsync(client, $"/api/Search?q={key}", ceoAToken);
        Assert.Equal(HttpStatusCode.OK, respA.StatusCode);
        var itemsA = bodyA.EnumerateArray().ToList();
        var typesA = itemsA.Select(x => x.Str("type")).ToHashSet();

        Assert.Contains("Customer", typesA);
        Assert.Contains("Product", typesA);
        Assert.Contains("Quotation", typesA);
        Assert.Contains("ARF", typesA);
        Assert.Contains("Work Order", typesA);
        Assert.Contains("Supply Quotation", typesA);
        Assert.Contains("Sales Invoice", typesA);
        Assert.Contains("Employee", typesA);
        Assert.Contains("Team Member", typesA);

        Assert.All(itemsA, item =>
        {
            var raw = item.GetRawText();
            Assert.DoesNotContain("Beta", raw, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("-BETA", raw, StringComparison.OrdinalIgnoreCase);
        });

        // Company B CEO sees Company B records and zero Company A leaks
        var (respB, bodyB) = await _f.GetJsonAsync(client, $"/api/Search?q={key}", ceoBToken);
        Assert.Equal(HttpStatusCode.OK, respB.StatusCode);
        var itemsB = bodyB.EnumerateArray().ToList();
        var typesB = itemsB.Select(x => x.Str("type")).ToHashSet();

        Assert.Contains("Customer", typesB);
        Assert.Contains("Product", typesB);
        Assert.Contains("Quotation", typesB);
        Assert.Contains("ARF", typesB);
        Assert.Contains("Work Order", typesB);
        Assert.Contains("Supply Quotation", typesB);
        Assert.Contains("Sales Invoice", typesB);

        Assert.All(itemsB, item =>
        {
            var raw = item.GetRawText();
            Assert.DoesNotContain("Alpha", raw, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("-ALPHA", raw, StringComparison.OrdinalIgnoreCase);
        });

        // Unprivileged Technician in Company A: Supply Quotations, Sales Invoices, Employees, and Team Members are hidden
        var (respTech, bodyTech) = await _f.GetJsonAsync(client, $"/api/Search?q={key}", techAToken);
        Assert.Equal(HttpStatusCode.OK, respTech.StatusCode);
        var itemsTech = bodyTech.EnumerateArray().ToList();
        var typesTech = itemsTech.Select(x => x.Str("type")).ToHashSet();

        Assert.Contains("Customer", typesTech);
        Assert.Contains("Product", typesTech);
        Assert.Contains("Quotation", typesTech);
        Assert.Contains("ARF", typesTech);
        Assert.Contains("Work Order", typesTech);

        Assert.DoesNotContain("Supply Quotation", typesTech);
        Assert.DoesNotContain("Sales Invoice", typesTech);
        Assert.DoesNotContain("Employee", typesTech);
        Assert.DoesNotContain("Team Member", typesTech);
    }

    [Fact]
    public async Task Company_counters_reflect_only_current_tenant_pending_items()
    {
        var tenantA = await _f.CreateTenantAsync("Counters Co A");
        var tenantB = await _f.CreateTenantAsync("Counters Co B");

        using (var scope = _f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();

            var custA = new Customer { TenantId = tenantA, Name = "Counters Cust A" };
            var custB = new Customer { TenantId = tenantB, Name = "Counters Cust B" };
            db.AddRange(custA, custB);
            await db.SaveChangesAsync();

            // Tenant A: 2 pending ARFs (+1 released, +1 rejected), 1 pending ARF exception, 2 pending quotations,
            // 2 pending expenses, 3 open work orders (+1 completed, +1 cancelled), 2 pending procurements (+1 completed)
            db.AddRange(
                new AmountRequestForm { TenantId = tenantA, ArfNumber = "ARF-A1", EmployeeName = "E1", Status = "Waiting for Director Approval" },
                new AmountRequestForm { TenantId = tenantA, ArfNumber = "ARF-A2", EmployeeName = "E2", Status = "Approved - Ready for Accounts" },
                new AmountRequestForm { TenantId = tenantA, ArfNumber = "ARF-A3", EmployeeName = "E3", Status = "Released" },
                new AmountRequestForm { TenantId = tenantA, ArfNumber = "ARF-A4", EmployeeName = "E4", Status = "Rejected by CEO" },

                new ArfExceptionRequest { TenantId = tenantA, EmployeeEmail = "e1@a.local", RequestedAmount = 50000m, Reason = "Urgent", Status = "Pending" },
                new ArfExceptionRequest { TenantId = tenantA, EmployeeEmail = "e2@a.local", RequestedAmount = 50000m, Reason = "Done", Status = "Approved" },

                new Quotation { TenantId = tenantA, CustomerId = custA.Id, QuoteNumber = "QT-CNTA-1", Status = QuotationStatus.Draft, IssueDate = DateTime.UtcNow, ExpiryDate = DateTime.UtcNow.AddDays(15), ValidUntil = DateTime.UtcNow.AddDays(15) },
                new Quotation { TenantId = tenantA, CustomerId = custA.Id, QuoteNumber = "QT-CNTA-2", Status = QuotationStatus.PendingApproval, IssueDate = DateTime.UtcNow, ExpiryDate = DateTime.UtcNow.AddDays(15), ValidUntil = DateTime.UtcNow.AddDays(15) },
                new Quotation { TenantId = tenantA, CustomerId = custA.Id, QuoteNumber = "QT-CNTA-3", Status = QuotationStatus.Approved, IssueDate = DateTime.UtcNow, ExpiryDate = DateTime.UtcNow.AddDays(15), ValidUntil = DateTime.UtcNow.AddDays(15) },

                new Expense { TenantId = tenantA, CreatedByEmail = "e1@a.local", Status = "Pending" },
                new Expense { TenantId = tenantA, CreatedByEmail = "e2@a.local", Status = "Pending" },
                new Expense { TenantId = tenantA, CreatedByEmail = "e3@a.local", Status = "Accepted" },

                new WorkOrder { TenantId = tenantA, CustomerId = custA.Id, JobNumber = "WO-A1", Description = "Open 1", Status = WorkOrderStatus.Created, ScheduledDate = DateTime.UtcNow, CreatedAt = DateTime.UtcNow },
                new WorkOrder { TenantId = tenantA, CustomerId = custA.Id, JobNumber = "WO-A2", Description = "Open 2", Status = WorkOrderStatus.InProgress, ScheduledDate = DateTime.UtcNow, CreatedAt = DateTime.UtcNow },
                new WorkOrder { TenantId = tenantA, CustomerId = custA.Id, JobNumber = "WO-A3", Description = "Open 3", Status = WorkOrderStatus.PendingApproval, ScheduledDate = DateTime.UtcNow, CreatedAt = DateTime.UtcNow },
                new WorkOrder { TenantId = tenantA, CustomerId = custA.Id, JobNumber = "WO-A4", Description = "Closed 1", Status = WorkOrderStatus.Completed, ScheduledDate = DateTime.UtcNow, CreatedAt = DateTime.UtcNow },
                new WorkOrder { TenantId = tenantA, CustomerId = custA.Id, JobNumber = "WO-A5", Description = "Closed 2", Status = WorkOrderStatus.Cancelled, ScheduledDate = DateTime.UtcNow, CreatedAt = DateTime.UtcNow },

                new ProcurementRequest { TenantId = tenantA, ProcurementNumber = "PR-A1", SupervisorName = "S1", SupervisorEmail = "s1@a.local", Status = "PendingRegionalHead" },
                new ProcurementRequest { TenantId = tenantA, ProcurementNumber = "PR-A2", SupervisorName = "S2", SupervisorEmail = "s2@a.local", Status = "PendingPDApproval" },
                new ProcurementRequest { TenantId = tenantA, ProcurementNumber = "PR-A3", SupervisorName = "S3", SupervisorEmail = "s3@a.local", Status = "Completed" }
            );

            // Tenant B noise (must never affect Tenant A's counters)
            db.AddRange(
                new AmountRequestForm { TenantId = tenantB, ArfNumber = "ARF-B1", EmployeeName = "B1", Status = "Waiting for CEO Approval" },
                new AmountRequestForm { TenantId = tenantB, ArfNumber = "ARF-B2", EmployeeName = "B2", Status = "Waiting for Director Approval" },
                new AmountRequestForm { TenantId = tenantB, ArfNumber = "ARF-B3", EmployeeName = "B3", Status = "PendingDirector" },
                new ArfExceptionRequest { TenantId = tenantB, EmployeeEmail = "b1@b.local", RequestedAmount = 90000m, Reason = "B", Status = "Pending" },
                new ArfExceptionRequest { TenantId = tenantB, EmployeeEmail = "b2@b.local", RequestedAmount = 90000m, Reason = "B", Status = "Pending" },
                new Quotation { TenantId = tenantB, CustomerId = custB.Id, QuoteNumber = "QT-CNTB-1", Status = QuotationStatus.PendingApproval, IssueDate = DateTime.UtcNow, ExpiryDate = DateTime.UtcNow.AddDays(15), ValidUntil = DateTime.UtcNow.AddDays(15) },
                new Expense { TenantId = tenantB, CreatedByEmail = "b1@b.local", Status = "Pending" },
                new WorkOrder { TenantId = tenantB, CustomerId = custB.Id, JobNumber = "WO-B1", Description = "B Open", Status = WorkOrderStatus.Assigned, ScheduledDate = DateTime.UtcNow, CreatedAt = DateTime.UtcNow },
                new ProcurementRequest { TenantId = tenantB, ProcurementNumber = "PR-B1", SupervisorName = "SB", SupervisorEmail = "sb@b.local", Status = "PendingRegionalHead" }
            );

            await db.SaveChangesAsync();
        }

        var ceoA = FzpFactory.UniqueEmail("cnt.ceoa");
        var ceoB = FzpFactory.UniqueEmail("cnt.ceob");
        await _f.CreateUserAsync(tenantA, ceoA, role: "CEO");
        await _f.CreateUserAsync(tenantB, ceoB, role: "CEO");

        var client = _f.CreateClient();
        var tokenA = await LoginAsync(client, ceoA);
        var tokenB = await LoginAsync(client, ceoB);

        var (respA, bodyA) = await _f.GetJsonAsync(client, "/api/company/counters", tokenA);
        Assert.Equal(HttpStatusCode.OK, respA.StatusCode);
        Assert.Equal(2, bodyA.GetProperty("pendingArfs").GetInt32());
        Assert.Equal(1, bodyA.GetProperty("pendingArfExceptions").GetInt32());
        Assert.Equal(2, bodyA.GetProperty("pendingQuotations").GetInt32());
        Assert.Equal(2, bodyA.GetProperty("pendingExpenses").GetInt32());
        Assert.Equal(3, bodyA.GetProperty("openWorkOrders").GetInt32());
        Assert.Equal(2, bodyA.GetProperty("pendingProcurements").GetInt32());

        var (respB, bodyB) = await _f.GetJsonAsync(client, "/api/company/counters", tokenB);
        Assert.Equal(HttpStatusCode.OK, respB.StatusCode);
        Assert.Equal(3, bodyB.GetProperty("pendingArfs").GetInt32());
        Assert.Equal(2, bodyB.GetProperty("pendingArfExceptions").GetInt32());
        Assert.Equal(1, bodyB.GetProperty("pendingQuotations").GetInt32());
        Assert.Equal(1, bodyB.GetProperty("pendingExpenses").GetInt32());
        Assert.Equal(1, bodyB.GetProperty("openWorkOrders").GetInt32());
        Assert.Equal(1, bodyB.GetProperty("pendingProcurements").GetInt32());
    }

    [Fact]
    public async Task List_endpoints_remain_array_by_default_and_return_paged_envelope_when_page_query_passed()
    {
        var tenantA = await _f.CreateTenantAsync("Paging Co A");
        var tenantB = await _f.CreateTenantAsync("Paging Co B");
        var tag = "PG" + Guid.NewGuid().ToString("N")[..6];

        using (var scope = _f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();

            var c1 = new Customer { TenantId = tenantA, Name = $"{tag}-NorthStar-1", Email = "ns1@a.local", IsProspect = true };
            var c2 = new Customer { TenantId = tenantA, Name = $"{tag}-NorthStar-2", Email = "ns2@a.local", IsProspect = true };
            var c3 = new Customer { TenantId = tenantA, Name = $"{tag}-NorthStar-3", Email = "ns3@a.local", IsProspect = false };
            var c4 = new Customer { TenantId = tenantA, Name = $"{tag}-OtherClient", Email = "other@a.local", IsProspect = false };
            var cB = new Customer { TenantId = tenantB, Name = $"{tag}-NorthStar-LEAK", Email = "leak@b.local", IsProspect = true };
            var catA = new Category { TenantId = tenantA, Name = $"Cat-{tag}" };
            db.AddRange(c1, c2, c3, c4, cB, catA);
            await db.SaveChangesAsync();

            db.AddRange(
                new Site { TenantId = tenantA, CustomerId = c1.Id, Name = $"{tag}-Site-1", City = "Lahore", Address = "Mall Rd" },
                new Site { TenantId = tenantB, CustomerId = cB.Id, Name = $"{tag}-Site-LEAK", City = "Karachi", Address = "Clifton" },
                new Product { TenantId = tenantA, CategoryId = catA.Id, Name = $"{tag}-Detector", ItemCode = $"DET-{tag}", Price = 900m },
                new Quotation { TenantId = tenantA, CustomerId = c1.Id, QuoteNumber = $"{tag}-QT-1", Status = QuotationStatus.Draft, IssueDate = DateTime.UtcNow, ExpiryDate = DateTime.UtcNow.AddDays(30), ValidUntil = DateTime.UtcNow.AddDays(30) },
                new WorkOrder { TenantId = tenantA, CustomerId = c1.Id, JobNumber = $"{tag}-JOB-1", Description = $"{tag} Job", Status = WorkOrderStatus.Created, ScheduledDate = DateTime.UtcNow, CreatedAt = DateTime.UtcNow },
                new AmountRequestForm { TenantId = tenantA, ArfNumber = $"{tag}-ARF-1", EmployeeName = "Emp A", EmployeeEmail = "emp@a.local", PurposeOfAdvance = tag, Status = "Waiting for Director Approval" },
                new Expense { TenantId = tenantA, CreatedByEmail = $"exp.{tag}@a.local", Status = "Pending" }
            );
            await db.SaveChangesAsync();
        }

        var ceoA = FzpFactory.UniqueEmail("pg.ceoa");
        await _f.CreateUserAsync(tenantA, ceoA, role: "CEO");

        var client = _f.CreateClient();
        var tokenA = await LoginAsync(client, ceoA);

        // 1. Default GET /api/Customers returns plain JSON array
        var (arrResp, arrBody) = await _f.GetJsonAsync(client, "/api/Customers", tokenA);
        Assert.Equal(HttpStatusCode.OK, arrResp.StatusCode);
        Assert.Equal(JsonValueKind.Array, arrBody.ValueKind);
        Assert.Equal(4, arrBody.GetArrayLength());
        Assert.DoesNotContain("LEAK", arrBody.GetRawText(), StringComparison.OrdinalIgnoreCase);

        // 2. Paged GET /api/Customers?page=1&pageSize=2&search=NorthStar returns envelope scoped to Tenant A
        var (pgResp, pgBody) = await _f.GetJsonAsync(client, $"/api/Customers?page=1&pageSize=2&search={tag}-northstar", tokenA);
        Assert.Equal(HttpStatusCode.OK, pgResp.StatusCode);
        Assert.Equal(JsonValueKind.Object, pgBody.ValueKind);
        Assert.Equal(3, pgBody.GetProperty("totalCount").GetInt32());
        Assert.Equal(1, pgBody.GetProperty("page").GetInt32());
        Assert.Equal(2, pgBody.GetProperty("pageSize").GetInt32());

        var page1Items = pgBody.GetProperty("items");
        Assert.Equal(JsonValueKind.Array, page1Items.ValueKind);
        Assert.Equal(2, page1Items.GetArrayLength());
        Assert.DoesNotContain("LEAK", page1Items.GetRawText(), StringComparison.OrdinalIgnoreCase);

        // Page 2 returns remaining 1 item
        var (_, pg2Body) = await _f.GetJsonAsync(client, $"/api/Customers?page=2&pageSize=2&search={tag}-northstar", tokenA);
        Assert.Equal(3, pg2Body.GetProperty("totalCount").GetInt32());
        Assert.Equal(2, pg2Body.GetProperty("page").GetInt32());
        Assert.Equal(1, pg2Body.GetProperty("items").GetArrayLength());

        // Status filter on Customers (prospect vs active)
        var (_, prospectBody) = await _f.GetJsonAsync(client, $"/api/Customers?page=1&pageSize=10&search={tag}-northstar&status=prospect", tokenA);
        Assert.Equal(2, prospectBody.GetProperty("totalCount").GetInt32());

        // 3. Verify all other high-volume list endpoints also remain Array by default and return paged envelope when ?page=1 is passed
        var otherEndpoints = new[]
        {
            "/api/Sites",
            "/api/Product",
            "/api/Quotation",
            "/api/WorkOrders",
            "/api/AmountRequestForms",
            "/api/Expenses"
        };

        foreach (var endpoint in otherEndpoints)
        {
            var (defaultResp, defaultBody) = await _f.GetJsonAsync(client, endpoint, tokenA);
            Assert.True(defaultResp.StatusCode == HttpStatusCode.OK, $"Default GET {endpoint} failed with {(int)defaultResp.StatusCode}");
            Assert.Equal(JsonValueKind.Array, defaultBody.ValueKind);
            Assert.DoesNotContain("LEAK", defaultBody.GetRawText(), StringComparison.OrdinalIgnoreCase);

            var (pagedResp, pagedBody) = await _f.GetJsonAsync(client, $"{endpoint}?page=1&pageSize=5&search={tag}", tokenA);
            Assert.True(pagedResp.StatusCode == HttpStatusCode.OK, $"Paged GET {endpoint} failed with {(int)pagedResp.StatusCode}");
            Assert.Equal(JsonValueKind.Object, pagedBody.ValueKind);
            Assert.Equal(1, pagedBody.GetProperty("totalCount").GetInt32());
            Assert.Equal(1, pagedBody.GetProperty("page").GetInt32());
            Assert.Equal(5, pagedBody.GetProperty("pageSize").GetInt32());
            Assert.Equal(1, pagedBody.GetProperty("items").GetArrayLength());
        }
    }
}
