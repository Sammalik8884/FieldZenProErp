using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using FieldZenPro.Infrastructure.Persistence;
using System.IdentityModel.Tokens.Jwt;
using System.Net;
using Xunit;

namespace FieldZenPro.Tests;

[Collection("api")]
public class SuperGateTests
{
    private readonly FzpFactory _f;
    private readonly HttpClient _client;

    public SuperGateTests(FzpFactory factory)
    {
        _f = factory;
        _client = factory.CreateClient();
    }

    private async Task<string> LoginToken(string email)
    {
        var (_, body) = await _f.PostJsonAsync(_client, "/api/Auth/login", new { email, password = FzpFactory.TestPassword });
        return body.Str("token");
    }

    [Fact]
    public async Task A_normal_company_admin_cannot_use_platform_tools()
    {
        var tenant = await _f.CreateTenantAsync("Ordinary Co");
        var email = FzpFactory.UniqueEmail("ceo");
        await _f.CreateUserAsync(tenant, email);
        var token = await LoginToken(email);

        var (me, meBody) = await _f.GetJsonAsync(_client, "/api/supergate/me", token);
        Assert.Equal(HttpStatusCode.OK, me.StatusCode);
        Assert.False(meBody.Bool("isOwner"));

        var (users, _) = await _f.GetJsonAsync(_client, "/api/supergate/users", token);
        Assert.Equal(HttpStatusCode.Forbidden, users.StatusCode);

        var (imp, _) = await _f.PostJsonAsync(_client, "/api/supergate/impersonate", new { tenantId = tenant, userId = "x" }, token);
        Assert.Equal(HttpStatusCode.Forbidden, imp.StatusCode);
    }

    [Fact]
    public async Task Anonymous_callers_get_401()
    {
        var (users, _) = await _f.GetJsonAsync(_client, "/api/supergate/users");
        Assert.Equal(HttpStatusCode.Unauthorized, users.StatusCode);
    }

    [Fact]
    public async Task A_platform_owner_can_impersonate_and_it_is_audited_and_revocable()
    {
        var ownerTenant = await _f.CreateTenantAsync("Platform HQ");
        var customerTenant = await _f.CreateTenantAsync("Customer Co");
        var ownerEmail = FzpFactory.PlatformOwnerEmail;
        // The owner address may already exist from another run in the same database; use a fresh tenant row only if needed.
        try { await _f.CreateUserAsync(ownerTenant, ownerEmail); } catch (InvalidOperationException) { }
        var targetEmail = FzpFactory.UniqueEmail("target");
        var targetId = await _f.CreateUserAsync(customerTenant, targetEmail, fullName: "Target Person");

        var ownerToken = await LoginToken(ownerEmail);
        Assert.NotEmpty(ownerToken);

        var (me, meBody) = await _f.GetJsonAsync(_client, "/api/supergate/me", ownerToken);
        Assert.True(meBody.Bool("isOwner"));

        var (list, listBody) = await _f.GetJsonAsync(_client, "/api/supergate/users", ownerToken);
        Assert.Equal(HttpStatusCode.OK, list.StatusCode);
        Assert.Contains(listBody.EnumerateArray(), u => u.Str("email") == targetEmail && u.Str("companyName") == "Customer Co");

        var (imp, impBody) = await _f.PostJsonAsync(_client, "/api/supergate/impersonate",
            new { tenantId = customerTenant, userId = targetId, reason = "integration test" }, ownerToken);
        Assert.Equal(HttpStatusCode.OK, imp.StatusCode);

        var impToken = impBody.Str("token");
        var jwt = new JwtSecurityTokenHandler().ReadJwtToken(impToken);
        Assert.Equal(customerTenant.ToString(), jwt.Claims.First(c => c.Type == "TenantId").Value);
        Assert.Equal(ownerEmail, jwt.Claims.First(c => c.Type == "impersonatedBy").Value);

        // The impersonation token works as that user...
        var (asTarget, _) = await _f.GetJsonAsync(_client, "/api/Auth/me", impToken);
        Assert.Equal(HttpStatusCode.OK, asTarget.StatusCode);

        // ...but cannot be used to reach the platform tools again.
        var (nested, _) = await _f.GetJsonAsync(_client, "/api/supergate/users", impToken);
        Assert.Equal(HttpStatusCode.Forbidden, nested.StatusCode);

        // The action is on the record.
        using var scope = _f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var audit = await db.AuditLogs.IgnoreQueryFilters()
            .Where(a => a.EntityName == "Impersonation" && a.Details!.Contains(targetEmail))
            .ToListAsync();
        Assert.Single(audit);
        Assert.Contains("integration test", audit[0].Details);

        // And it can be shut off server-side.
        var sid = Guid.Parse(jwt.Claims.First(c => c.Type == "sid").Value);
        await db.UserSessions.Where(s => s.Id == sid).ExecuteUpdateAsync(s => s.SetProperty(x => x.RevokedAt, DateTime.UtcNow));
        var sessions = scope.ServiceProvider.GetRequiredService<FieldZenPro.Application.Interfaces.ISessionService>();
        await sessions.RevokeAsync(sid, "test"); // also clears the in-memory cache
        var (revoked, revokedBody) = await _f.GetJsonAsync(_client, "/api/Auth/me", impToken);
        Assert.Equal(HttpStatusCode.Unauthorized, revoked.StatusCode);
        Assert.Equal("session_revoked", revokedBody.Str("code"));
    }
}
