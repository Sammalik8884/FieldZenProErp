using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using FieldZenPro.Domain.Entities;
using FieldZenPro.Infrastructure.Persistence;
using System.IdentityModel.Tokens.Jwt;
using System.Net;
using Xunit;

namespace FieldZenPro.Tests;

[Collection("api")]
public class AuthFlowTests
{
    private readonly FzpFactory _f;
    private readonly HttpClient _client;

    public AuthFlowTests(FzpFactory factory)
    {
        _f = factory;
        _client = factory.CreateClient();
    }

    private static string TenantClaim(string jwt)
        => new JwtSecurityTokenHandler().ReadJwtToken(jwt).Claims.First(c => c.Type == "TenantId").Value;

    private static string Claim(string jwt, string type)
        => new JwtSecurityTokenHandler().ReadJwtToken(jwt).Claims.FirstOrDefault(c => c.Type == type)?.Value ?? "";

    private Task<(HttpResponseMessage Response, System.Text.Json.JsonElement Body)> Login(string email, string password)
        => _f.PostJsonAsync(_client, "/api/Auth/login", new { email, password });

    [Fact]
    public async Task Login_succeeds_and_returns_access_and_refresh_tokens()
    {
        var tenant = await _f.CreateTenantAsync("Solo Co");
        var email = FzpFactory.UniqueEmail("solo");
        await _f.CreateUserAsync(tenant, email);

        var (response, body) = await Login(email, FzpFactory.TestPassword);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.NotEmpty(body.Str("token"));
        Assert.NotEmpty(body.Str("refreshToken"));
        Assert.Equal(tenant.ToString(), TenantClaim(body.Str("token")));
        Assert.NotEmpty(Claim(body.Str("token"), "sid"));

        // and the token actually works
        var (me, _) = await _f.GetJsonAsync(_client, "/api/Auth/me", body.Str("token"));
        Assert.Equal(HttpStatusCode.OK, me.StatusCode);
    }

    [Fact]
    public async Task Wrong_password_is_rejected_with_a_generic_error()
    {
        var tenant = await _f.CreateTenantAsync("Wrong Pw Co");
        var email = FzpFactory.UniqueEmail("wrongpw");
        await _f.CreateUserAsync(tenant, email);

        var (response, body) = await Login(email, "Not-The-Password1!");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal("invalid_credentials", body.Str("code"));
    }

    [Fact]
    public async Task Same_email_in_two_companies_with_different_passwords_only_opens_the_matching_company()
    {
        var t1 = await _f.CreateTenantAsync("Alpha Ltd");
        var t2 = await _f.CreateTenantAsync("Beta Ltd");
        var email = FzpFactory.UniqueEmail("shared");
        await _f.CreateUserAsync(t1, email, "AlphaPass1!");
        await _f.CreateUserAsync(t2, email, "BetaPass2!");

        var (r1, b1) = await Login(email, "AlphaPass1!");
        Assert.Equal(HttpStatusCode.OK, r1.StatusCode);
        Assert.False(b1.Bool("requiresTenantSelection"));
        Assert.Equal(t1.ToString(), TenantClaim(b1.Str("token")));

        var (r2, b2) = await Login(email, "BetaPass2!");
        Assert.Equal(HttpStatusCode.OK, r2.StatusCode);
        Assert.False(b2.Bool("requiresTenantSelection"));
        Assert.Equal(t2.ToString(), TenantClaim(b2.Str("token")));
    }

    [Fact]
    public async Task Same_email_and_same_password_in_two_companies_requires_a_company_choice_that_cannot_be_forged()
    {
        var t1 = await _f.CreateTenantAsync("Gamma Ltd");
        var t2 = await _f.CreateTenantAsync("Delta Ltd");
        var other = await _f.CreateTenantAsync("Unrelated Ltd");
        var email = FzpFactory.UniqueEmail("multi");
        await _f.CreateUserAsync(t1, email);
        await _f.CreateUserAsync(t2, email);
        var otherEmail = FzpFactory.UniqueEmail("victim");
        await _f.CreateUserAsync(other, otherEmail, "VictimPass9!");

        var (r, body) = await Login(email, FzpFactory.TestPassword);
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        Assert.True(body.Bool("requiresTenantSelection"));
        var temp = body.Str("tempToken");
        Assert.NotEmpty(temp);
        Assert.False(body.TryGetProperty("token", out var t) && !string.IsNullOrEmpty(t.GetString()));

        // A temp token is not an access token.
        var (me, _) = await _f.GetJsonAsync(_client, "/api/Auth/me", temp);
        Assert.Equal(HttpStatusCode.Unauthorized, me.StatusCode);

        // Picking an allowed company works...
        var (ok, okBody) = await _f.PostJsonAsync(_client, "/api/Auth/login-step-two", new { tempToken = temp, tenantId = t2 });
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        Assert.Equal(t2.ToString(), TenantClaim(okBody.Str("token")));

        // ...picking a company the person has no verified login for does not.
        var (bad, _) = await _f.PostJsonAsync(_client, "/api/Auth/login-step-two", new { tempToken = temp, tenantId = other });
        Assert.Equal(HttpStatusCode.Unauthorized, bad.StatusCode);
    }

    [Fact]
    public async Task Inactive_user_cannot_sign_in()
    {
        var tenant = await _f.CreateTenantAsync("Inactive Co");
        var email = FzpFactory.UniqueEmail("inactive");
        await _f.CreateUserAsync(tenant, email, active: false);

        var (response, body) = await Login(email, FzpFactory.TestPassword);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Equal("account_inactive", body.Str("code"));
    }

    [Fact]
    public async Task Suspended_company_cannot_sign_in()
    {
        var tenant = await _f.CreateTenantAsync("Suspended Co", active: false);
        var email = FzpFactory.UniqueEmail("suspended");
        await _f.CreateUserAsync(tenant, email);

        var (response, body) = await Login(email, FzpFactory.TestPassword);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Equal("company_suspended", body.Str("code"));
    }

    [Fact]
    public async Task Ten_wrong_passwords_lock_the_account_even_for_the_right_password()
    {
        var tenant = await _f.CreateTenantAsync("Lockout Co");
        var email = FzpFactory.UniqueEmail("lockout");
        await _f.CreateUserAsync(tenant, email);

        for (var i = 0; i < 10; i++)
            await Login(email, "Wrong-Password-" + i);

        var (response, body) = await Login(email, FzpFactory.TestPassword);
        Assert.Equal((HttpStatusCode)429, response.StatusCode);
        Assert.Equal("account_locked", body.Str("code"));
    }

    [Fact]
    public async Task Refresh_rotates_tokens_and_stolen_old_tokens_revoke_the_session()
    {
        var tenant = await _f.CreateTenantAsync("Refresh Co");
        var email = FzpFactory.UniqueEmail("refresh");
        await _f.CreateUserAsync(tenant, email);

        var (_, login) = await Login(email, FzpFactory.TestPassword);
        var access1 = login.Str("token");
        var refresh1 = login.Str("refreshToken");
        var sid = Claim(access1, "sid");

        // 1) a normal refresh returns brand-new tokens
        var (r2, b2) = await _f.PostJsonAsync(_client, "/api/Auth/refresh", new { refreshToken = refresh1 });
        Assert.Equal(HttpStatusCode.OK, r2.StatusCode);
        var refresh2 = b2.Str("refreshToken");
        Assert.NotEqual(refresh1, refresh2);
        Assert.Equal(sid, Claim(b2.Str("token"), "sid"));

        // 2) replaying the old token a moment later looks like two tabs racing: told to retry, session survives
        var (race, raceBody) = await _f.PostJsonAsync(_client, "/api/Auth/refresh", new { refreshToken = refresh1 });
        Assert.Equal(HttpStatusCode.Conflict, race.StatusCode);
        Assert.Equal("concurrent_refresh", raceBody.Str("code"));
        var (stillOk, _) = await _f.GetJsonAsync(_client, "/api/Auth/me", b2.Str("token"));
        Assert.Equal(HttpStatusCode.OK, stillOk.StatusCode);

        // 3) replaying it long after the rotation = theft: the whole session is revoked
        using (var scope = _f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var id = Guid.Parse(sid);
            await db.UserSessions.Where(s => s.Id == id)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.LastUsedAt, DateTime.UtcNow.AddMinutes(-5)));
        }
        var (theft, _) = await _f.PostJsonAsync(_client, "/api/Auth/refresh", new { refreshToken = refresh1 });
        Assert.Equal(HttpStatusCode.Unauthorized, theft.StatusCode);

        var (afterTheft, afterBody) = await _f.PostJsonAsync(_client, "/api/Auth/refresh", new { refreshToken = refresh2 });
        Assert.Equal(HttpStatusCode.Unauthorized, afterTheft.StatusCode);

        var (revoked, revokedBody) = await _f.GetJsonAsync(_client, "/api/Auth/me", b2.Str("token"));
        Assert.Equal(HttpStatusCode.Unauthorized, revoked.StatusCode);
        Assert.Equal("session_revoked", revokedBody.Str("code"));
    }

    [Fact]
    public async Task Logout_ends_the_session_immediately()
    {
        var tenant = await _f.CreateTenantAsync("Logout Co");
        var email = FzpFactory.UniqueEmail("logout");
        await _f.CreateUserAsync(tenant, email);

        var (_, login) = await Login(email, FzpFactory.TestPassword);
        var access = login.Str("token");

        var (before, _) = await _f.GetJsonAsync(_client, "/api/Auth/me", access);
        Assert.Equal(HttpStatusCode.OK, before.StatusCode);

        var (logout, _) = await _f.PostJsonAsync(_client, "/api/Auth/logout", new { refreshToken = login.Str("refreshToken") }, access);
        Assert.Equal(HttpStatusCode.OK, logout.StatusCode);

        var (after, afterBody) = await _f.GetJsonAsync(_client, "/api/Auth/me", access);
        Assert.Equal(HttpStatusCode.Unauthorized, after.StatusCode);
        Assert.Equal("session_revoked", afterBody.Str("code"));

        var (refreshAfter, _) = await _f.PostJsonAsync(_client, "/api/Auth/refresh", new { refreshToken = login.Str("refreshToken") });
        Assert.Equal(HttpStatusCode.Unauthorized, refreshAfter.StatusCode);
    }

    [Fact]
    public async Task Deactivating_a_user_ends_their_sessions()
    {
        var tenant = await _f.CreateTenantAsync("Deactivate Co");
        var adminEmail = FzpFactory.UniqueEmail("admin");
        var staffEmail = FzpFactory.UniqueEmail("staff");
        await _f.CreateUserAsync(tenant, adminEmail);
        var staffId = await _f.CreateUserAsync(tenant, staffEmail, role: "Engineer");

        var (_, staffLogin) = await Login(staffEmail, FzpFactory.TestPassword);
        var (_, adminLogin) = await Login(adminEmail, FzpFactory.TestPassword);
        var (ok, _) = await _f.GetJsonAsync(_client, "/api/Auth/me", staffLogin.Str("token"));
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);

        using var request = new HttpRequestMessage(HttpMethod.Put, $"/api/Auth/users/{staffId}")
        {
            Content = System.Net.Http.Json.JsonContent.Create(new { fullName = "Staff", designation = "x", roles = new[] { "Engineer" }, isActive = false })
        };
        request.Headers.Authorization = new("Bearer", adminLogin.Str("token"));
        var update = await _client.SendAsync(request);
        Assert.Equal(HttpStatusCode.OK, update.StatusCode);

        var (after, afterBody) = await _f.GetJsonAsync(_client, "/api/Auth/me", staffLogin.Str("token"));
        Assert.Equal(HttpStatusCode.Unauthorized, after.StatusCode);
        Assert.Equal("session_revoked", afterBody.Str("code"));

        var (relogin, reloginBody) = await Login(staffEmail, FzpFactory.TestPassword);
        Assert.Equal(HttpStatusCode.Forbidden, relogin.StatusCode);
        Assert.Equal("account_inactive", reloginBody.Str("code"));
    }
}
