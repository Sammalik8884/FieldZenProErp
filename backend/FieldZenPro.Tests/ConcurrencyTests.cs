using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Entities;
using FieldZenPro.Domain.Entities.CRM;
using FieldZenPro.Infrastructure.Persistence;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

namespace FieldZenPro.Tests;

[Collection("api")]
public class ConcurrencyTests
{
    private readonly FzpFactory _f;

    public ConcurrencyTests(FzpFactory factory) => _f = factory;

    private async Task<string> LoginAsync(HttpClient client, string email)
    {
        var (_, body) = await _f.PostJsonAsync(client, "/api/Auth/login", new { email, password = FzpFactory.TestPassword });
        return body.Str("token");
    }

    private static HttpRequestMessage Req(HttpMethod method, string url, string token, object? payload = null)
    {
        var req = new HttpRequestMessage(method, url);
        req.Headers.Authorization = new("Bearer", token);
        if (payload != null) req.Content = JsonContent.Create(payload);
        return req;
    }

    // ── numbering ────────────────────────────────────────────────────────────────────────────────
    [Fact]
    public async Task Thirty_parallel_requests_get_thirty_different_document_numbers()
    {
        var tenant = await _f.CreateTenantAsync("Numbering Co");
        var docType = "T" + Guid.NewGuid().ToString("N")[..8];

        var results = await Task.WhenAll(Enumerable.Range(0, 30).Select(async _ =>
        {
            using var scope = _f.Services.CreateScope();
            var numbers = scope.ServiceProvider.GetRequiredService<IDocumentNumberService>();
            return await numbers.NextAsync(tenant, docType);
        }));

        Assert.Equal(30, results.Distinct().Count());
        Assert.Equal(Enumerable.Range(1, 30).Select(i => (long)i), results.OrderBy(x => x));
    }

    [Fact]
    public async Task A_new_counter_continues_after_existing_documents()
    {
        var tenant = await _f.CreateTenantAsync("Seed Co");
        using var scope = _f.Services.CreateScope();
        var numbers = scope.ServiceProvider.GetRequiredService<IDocumentNumberService>();
        var first = await numbers.NextAsync(tenant, "SEEDED", "", () => Task.FromResult(41L));
        var second = await numbers.NextAsync(tenant, "SEEDED", "", () => Task.FromResult(999L)); // seed only used once
        Assert.Equal(42, first);
        Assert.Equal(43, second);
    }

    // ── stock ────────────────────────────────────────────────────────────────────────────────────
    [Fact]
    public async Task Parallel_checkouts_can_never_take_more_stock_than_exists()
    {
        var tenant = await _f.CreateTenantAsync("Stock Co");
        int siteId, toolId;
        using (var scope = _f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var customer = new Customer { TenantId = tenant, Name = "Stock customer" };
            db.Customers.Add(customer);
            await db.SaveChangesAsync();
            var site = new Site { TenantId = tenant, Name = "Stock site", CustomerId = customer.Id };
            var tool = new StoreTool { TenantId = tenant, Description = "Drill" };
            db.AddRange(site, tool);
            await db.SaveChangesAsync();
            db.SiteToolStocks.Add(new SiteToolStock { TenantId = tenant, SiteId = site.Id, StoreToolId = tool.Id, AvailableQuantity = 5 });
            await db.SaveChangesAsync();
            siteId = site.Id; toolId = tool.Id;
        }

        var email = FzpFactory.UniqueEmail("store");
        await _f.CreateUserAsync(tenant, email, role: "Procurement Executive");
        var client = _f.CreateClient();
        var token = await LoginAsync(client, email);
        Assert.NotEmpty(token);

        var payload = new { siteId, date = DateTime.UtcNow, timeOut = DateTime.UtcNow, items = new[] { new { storeToolId = toolId, quantityOut = 1 } } };
        var responses = await Task.WhenAll(Enumerable.Range(0, 15).Select(async _ =>
        {
            using var req = Req(HttpMethod.Post, "/api/StoreDailyLogs/checkout", token, payload);
            return (await client.SendAsync(req)).StatusCode;
        }));

        Assert.Equal(5, responses.Count(s => s == HttpStatusCode.OK));
        Assert.Equal(10, responses.Count(s => s == HttpStatusCode.BadRequest));

        using var verify = _f.Services.CreateScope();
        var vdb = verify.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var left = await vdb.SiteToolStocks.IgnoreQueryFilters().Where(s => s.SiteId == siteId && s.StoreToolId == toolId).Select(s => s.AvailableQuantity).SingleAsync();
        Assert.Equal(0, left);
    }

    // ── optimistic locking ───────────────────────────────────────────────────────────────────────
    [Fact]
    public async Task A_stale_edit_is_rejected_with_409_instead_of_overwriting()
    {
        var tenant = await _f.CreateTenantAsync("Locking Co");
        int customerId;
        using (var scope = _f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var c = new Customer { TenantId = tenant, Name = "Original" };
            db.Customers.Add(c);
            await db.SaveChangesAsync();
            customerId = c.Id;
        }

        var emailA = FzpFactory.UniqueEmail("one"); var emailB = FzpFactory.UniqueEmail("two");
        await _f.CreateUserAsync(tenant, emailA);
        await _f.CreateUserAsync(tenant, emailB);
        var client = _f.CreateClient();
        var tokenA = await LoginAsync(client, emailA);
        var tokenB = await LoginAsync(client, emailB);

        // both open the same record
        var (_, readA) = await _f.GetJsonAsync(client, $"/api/Customers/{customerId}", tokenA);
        var (_, readB) = await _f.GetJsonAsync(client, $"/api/Customers/{customerId}", tokenB);
        var versionA = readA.Str("rowVersion");
        var versionB = readB.Str("rowVersion");
        Assert.NotEmpty(versionA);
        Assert.Equal(versionA, versionB);

        object Edit(string name, string version) => new { name, email = "x@test.local", phone = "1", address = "a", taxNumber = "t", isProspect = true, rowVersion = version };

        using (var first = Req(HttpMethod.Put, $"/api/Customers/{customerId}", tokenA, Edit("Edited by A", versionA)))
            Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(first)).StatusCode);

        using var second = Req(HttpMethod.Put, $"/api/Customers/{customerId}", tokenB, Edit("Edited by B", versionB));
        var secondResponse = await client.SendAsync(second);
        Assert.Equal(HttpStatusCode.Conflict, secondResponse.StatusCode);
        var body = JsonDocument.Parse(await secondResponse.Content.ReadAsStringAsync()).RootElement;
        Assert.Equal("concurrency_conflict", body.Str("code"));

        // A's edit is the one that survived.
        var (_, after) = await _f.GetJsonAsync(client, $"/api/Customers/{customerId}", tokenA);
        Assert.Equal("Edited by A", after.Str("name"));

        // An update that sends NO version still works (old clients keep last-write-wins).
        using var legacy = Req(HttpMethod.Put, $"/api/Customers/{customerId}", tokenB, new { name = "Legacy edit", email = "x@test.local", phone = "1", address = "a", taxNumber = "t", isProspect = true });
        Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(legacy)).StatusCode);
    }

    // ── sessions ─────────────────────────────────────────────────────────────────────────────────
    [Fact]
    public async Task Signing_in_beyond_the_session_limit_ends_the_oldest_sign_in()
    {
        var tenant = await _f.CreateTenantAsync("Sessions Co");
        using (var scope = _f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            await db.Tenants.Where(t => t.Id == tenant).ExecuteUpdateAsync(s => s.SetProperty(t => t.MaxSessionsPerUser, 2));
        }
        var email = FzpFactory.UniqueEmail("multi");
        await _f.CreateUserAsync(tenant, email);
        var client = _f.CreateClient();

        var t1 = await LoginAsync(client, email);
        var t2 = await LoginAsync(client, email);
        Assert.Equal(HttpStatusCode.OK, (await _f.GetJsonAsync(client, "/api/Auth/me", t1)).Response.StatusCode);

        var t3 = await LoginAsync(client, email);

        var (r1, b1) = await _f.GetJsonAsync(client, "/api/Auth/me", t1);
        Assert.Equal(HttpStatusCode.Unauthorized, r1.StatusCode);
        Assert.Equal("session_revoked", b1.Str("code"));
        Assert.Equal(HttpStatusCode.OK, (await _f.GetJsonAsync(client, "/api/Auth/me", t2)).Response.StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await _f.GetJsonAsync(client, "/api/Auth/me", t3)).Response.StatusCode);
    }

    // ── seats ────────────────────────────────────────────────────────────────────────────────────
    [Fact]
    public async Task A_company_cannot_have_more_active_users_than_its_seat_limit()
    {
        var tenant = await _f.CreateTenantAsync("Seats Co");
        using (var scope = _f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            await db.Tenants.Where(t => t.Id == tenant).ExecuteUpdateAsync(s => s.SetProperty(t => t.MaxUsers, 2));
        }
        var adminEmail = FzpFactory.UniqueEmail("admin");
        await _f.CreateUserAsync(tenant, adminEmail);
        var client = _f.CreateClient();
        var token = await LoginAsync(client, adminEmail);

        var lastBody = "";
        async Task<(HttpStatusCode Status, string Id)> Create(string email)
        {
            using var req = Req(HttpMethod.Post, "/api/Auth/create-user", token,
                new { fullName = "Seat User", email, password = FzpFactory.TestPassword, roles = new[] { "Technician" } });
            var resp = await client.SendAsync(req);
            return (resp.StatusCode, email);
        }

        var second = FzpFactory.UniqueEmail("seat2");
        var third = FzpFactory.UniqueEmail("seat3");
        Assert.True(HttpStatusCode.OK == (await Create(second)).Status, "create seat 2: " + lastBody);          // seat 2 of 2
        Assert.Equal(HttpStatusCode.BadRequest, (await Create(third)).Status);   // no seat left

        // Deactivating a user frees the seat; reactivating while full is refused.
        string secondId;
        using (var scope = _f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            secondId = await db.Users.Where(u => u.Email == second).Select(u => u.Id).SingleAsync();
        }

        object Update(bool active) => new { fullName = "Seat User", roles = new[] { "Technician" }, isActive = active };
        using (var deactivate = Req(HttpMethod.Put, $"/api/Auth/users/{secondId}", token, Update(false)))
            Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(deactivate)).StatusCode);

        Assert.True(HttpStatusCode.OK == (await Create(third)).Status, "create after free: " + lastBody);            // seat freed and taken

        using var reactivate = Req(HttpMethod.Put, $"/api/Auth/users/{secondId}", token, Update(true));
        Assert.NotEqual(HttpStatusCode.OK, (await client.SendAsync(reactivate)).StatusCode);
    }
}
