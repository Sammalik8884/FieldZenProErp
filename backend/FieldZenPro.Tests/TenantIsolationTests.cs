using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using FieldZenPro.Domain.Entities;
using FieldZenPro.Domain.Entities.Platform;
using FieldZenPro.Domain.Interfaces;
using FieldZenPro.Infrastructure.Persistence;
using Xunit;

namespace FieldZenPro.Tests;

[Collection("api")]
public class TenantIsolationTests
{
    private readonly FzpFactory _f;

    public TenantIsolationTests(FzpFactory factory) => _f = factory;

    /// <summary>Entities that are deliberately NOT owned by a company.</summary>
    private static readonly HashSet<Type> Global = new()
    {
        typeof(Tenant), typeof(SubscriptionPlan), typeof(TenantSubscription), typeof(UserSession),
        typeof(PlatformAdminSecurity), typeof(PlatformAuditLog), typeof(PlatformInvoice), typeof(PlatformAnnouncement),
        typeof(AppUser), typeof(IdentityRole), typeof(IdentityUserRole<string>), typeof(IdentityUserClaim<string>),
        typeof(IdentityUserLogin<string>), typeof(IdentityRoleClaim<string>), typeof(IdentityUserToken<string>)
    };

    [Fact]
    public void Every_company_owned_entity_is_tenant_scoped_and_has_a_query_filter()
    {
        using var scope = _f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();

        var problems = new List<string>();
        foreach (var et in db.Model.GetEntityTypes())
        {
            var clr = et.ClrType;
            if (Global.Contains(clr) || et.IsOwned()) continue;
            if (!typeof(ITenantEntity).IsAssignableFrom(clr)) { problems.Add($"{clr.Name}: does not implement ITenantEntity"); continue; }
            if (et.GetQueryFilter() == null && et.BaseType == null) problems.Add($"{clr.Name}: no query filter");
            var hasIsDeleted = clr.GetProperty("IsDeleted")?.PropertyType == typeof(bool);
            if (hasIsDeleted && !typeof(ISoftDeletable).IsAssignableFrom(clr)) problems.Add($"{clr.Name}: has IsDeleted but is not ISoftDeletable");
        }

        Assert.True(problems.Count == 0, "Tenant isolation gaps:\n" + string.Join("\n", problems));
    }

    // ── Behavioral: company B must never see or touch company A's records ─────────────────────

    private async Task<string> LoginAsync(HttpClient client, string email)
    {
        var (_, body) = await _f.PostJsonAsync(client, "/api/Auth/login", new { email, password = FzpFactory.TestPassword });
        return body.Str("token");
    }

    [Fact]
    public async Task Company_B_cannot_read_modify_or_delete_company_A_records()
    {
        var tenantA = await _f.CreateTenantAsync("Isolation A");
        var tenantB = await _f.CreateTenantAsync("Isolation B");
        var marker = "ISO" + Guid.NewGuid().ToString("N")[..10];

        int customerId, invoiceId, chequeId, officeId;
        using (var scope = _f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var customer = new FieldZenPro.Domain.Entities.CRM.Customer { TenantId = tenantA, Name = marker + "-customer" };
            var invoice = new FieldZenPro.Domain.Entities.sales.SalesInvoice { TenantId = tenantA, InvoiceNumber = marker + "-inv", CustomerName = marker + "-cust" };
            var cheque = new FieldZenPro.Domain.Entities.Finance.Cheque { TenantId = tenantA, ChequeNumber = marker + "-chq" };
            var office = new FieldZenPro.Domain.Entities.CRM.Office { TenantId = tenantA, Name = marker + "-office" };
            db.AddRange(customer, invoice, cheque, office);
            await db.SaveChangesAsync();
            customerId = customer.Id; invoiceId = invoice.Id; chequeId = cheque.Id; officeId = office.Id;
        }

        var emailA = FzpFactory.UniqueEmail("a"); var emailB = FzpFactory.UniqueEmail("b");
        await _f.CreateUserAsync(tenantA, emailA);
        await _f.CreateUserAsync(tenantB, emailB);
        var client = _f.CreateClient();
        var tokenA = await LoginAsync(client, emailA);
        var tokenB = await LoginAsync(client, emailB);

        var lists = new[] { "/api/Customers", "/api/SalesInvoice", "/api/Cheques", "/api/Offices" };
        foreach (var url in lists)
        {
            var (respA, _) = await _f.GetJsonAsync(client, url, tokenA);
            var textA = await ReadRawAsync(client, url, tokenA);
            Assert.True(textA.Contains(marker), $"company A should see its own record at {url} (status {(int)respA.StatusCode})");

            var textB = await ReadRawAsync(client, url, tokenB);
            Assert.False(textB.Contains(marker), $"company B must not see company A's record at {url}");
        }

        foreach (var url in new[] { $"/api/Customers/{customerId}", $"/api/SalesInvoice/{invoiceId}", $"/api/Cheques/{chequeId}", $"/api/Offices/{officeId}" })
        {
            var textB = await ReadRawAsync(client, url, tokenB);
            Assert.False(textB.Contains(marker), $"company B must not read {url}");
        }

        // Deleting company A's rows as company B must not work.
        foreach (var url in new[] { $"/api/Customers/{customerId}", $"/api/SalesInvoice/{invoiceId}", $"/api/Cheques/{chequeId}", $"/api/Offices/{officeId}" })
        {
            using var req = new HttpRequestMessage(HttpMethod.Delete, url);
            req.Headers.Authorization = new("Bearer", tokenB);
            await client.SendAsync(req);
        }

        using (var scope = _f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            Assert.False((await db.Set<FieldZenPro.Domain.Entities.CRM.Customer>().IgnoreQueryFilters().FirstAsync(c => c.Id == customerId)).IsDeleted);
            Assert.False((await db.Set<FieldZenPro.Domain.Entities.sales.SalesInvoice>().IgnoreQueryFilters().FirstAsync(c => c.Id == invoiceId)).IsDeleted);
            Assert.False((await db.Set<FieldZenPro.Domain.Entities.Finance.Cheque>().IgnoreQueryFilters().FirstAsync(c => c.Id == chequeId)).IsDeleted);
            Assert.False((await db.Set<FieldZenPro.Domain.Entities.CRM.Office>().IgnoreQueryFilters().FirstAsync(c => c.Id == officeId)).IsDeleted);
        }
    }

    [Fact]
    public async Task A_row_can_never_be_written_into_another_company()
    {
        var tenantA = await _f.CreateTenantAsync("Write A");
        var tenantB = await _f.CreateTenantAsync("Write B");
        var email = FzpFactory.UniqueEmail("w");
        await _f.CreateUserAsync(tenantA, email);
        var token = await LoginAsync(_f.CreateClient(), email);
        Assert.NotEmpty(token);

        // A request scoped to company A tries to insert a row owned by company B.
        var accessor = new Microsoft.AspNetCore.Http.HttpContextAccessor();
        var ctx = new Microsoft.AspNetCore.Http.DefaultHttpContext();
        ctx.User = new System.Security.Claims.ClaimsPrincipal(new System.Security.Claims.ClaimsIdentity(
            new[] { new System.Security.Claims.Claim("TenantId", tenantA.ToString()) }, "test"));
        accessor.HttpContext = ctx;

        using var scope = _f.Services.CreateScope();
        var options = scope.ServiceProvider.GetRequiredService<DbContextOptions<ApplicationDbContext>>();
        var asA = new ApplicationDbContext(
            new FieldZenPro.Infrastructure.Services.CurrentUserService(accessor, scope.ServiceProvider.GetRequiredService<IServiceScopeFactory>(),
                new FieldZenPro.Infrastructure.Services.TenantScope()), options);

        asA.Offices.Add(new FieldZenPro.Domain.Entities.CRM.Office { TenantId = tenantB, Name = "smuggled" });
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => asA.SaveChangesAsync());
    }

    private static async Task<string> ReadRawAsync(HttpClient client, string url, string token)
    {
        using var req = new HttpRequestMessage(HttpMethod.Get, url);
        req.Headers.Authorization = new("Bearer", token);
        var resp = await client.SendAsync(req);
        return await resp.Content.ReadAsStringAsync();
    }
}