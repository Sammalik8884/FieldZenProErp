using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Entities;
using FieldZenPro.Infrastructure.Persistence;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

namespace FieldZenPro.Tests;

/// <summary>Records emails instead of sending them.</summary>
public class FakeEmailService : IEmailService
{
    public List<(string To, string Subject, string Body)> Sent { get; } = new();

    public Task SendEmailAsync(string toEmail, string subject, string body, bool isHtml = true)
    {
        lock (Sent) Sent.Add((toEmail, subject, body));
        return Task.CompletedTask;
    }

    public Task SendEmailWithAttachmentAsync(string toEmail, string subject, string body, byte[] attachment, string fileName)
        => SendEmailAsync(toEmail, subject, body);
}

/// <summary>Never touches Azure.</summary>
public class FakeBlobService : IBlobService
{
    public Task<string> UploadAsync(Microsoft.AspNetCore.Http.IFormFile file, string fileName) => Task.FromResult($"https://fake.blob/{fileName}");
    public Task<string> UploadStreamAsync(Stream stream, string fileName, string contentType) => Task.FromResult($"https://fake.blob/{fileName}");
    public string GenerateSasUrl(string rawBlobUrl, int expiryMinutes = 60, bool isDownload = false) => rawBlobUrl;
}

/// <summary>
/// Hosts the REAL application (same Program.cs, same migrations) against a throw-away LocalDB database.
/// One instance is shared by every test class (see ApiCollection) so the database is created once.
/// </summary>
public class FzpFactory : WebApplicationFactory<Program>
{
    public const string TestPassword = "Passw0rd!x";
    public const string PlatformOwnerEmail = "platform.owner@fieldzenpro.test";
    private readonly string _dbName = "FZP_Test_" + Guid.NewGuid().ToString("N");
    private readonly string _masterConnection = "Server=(localdb)\\MSSQLLocalDB;Database=master;Trusted_Connection=True;TrustServerCertificate=True;";

    public FakeEmailService Email { get; } = new();

    public FzpFactory()
    {
        // Environment variables outrank appsettings.json, so a developer's local appsettings (which may hold real
        // secrets / a real database) can never leak into the test run.
        Environment.SetEnvironmentVariable("ASPNETCORE_ENVIRONMENT", "Testing");
        Environment.SetEnvironmentVariable("ConnectionStrings__DefaultConnection",
            $"Server=(localdb)\\MSSQLLocalDB;Database={_dbName};Trusted_Connection=True;TrustServerCertificate=True;");
        Environment.SetEnvironmentVariable("JwtSettings__Key", "integration-test-signing-key-0123456789-abcdef");
        Environment.SetEnvironmentVariable("JwtSettings__Issuer", "FieldZenPro");
        Environment.SetEnvironmentVariable("JwtSettings__Audience", "FieldZenPro_Users");
        Environment.SetEnvironmentVariable("Platform__OwnerEmails__0", PlatformOwnerEmail);
        Environment.SetEnvironmentVariable("App__FrontendBaseUrl", "https://app.test");
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Testing");
        builder.ConfigureAppConfiguration((_, cfg) =>
        {
            cfg.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["AI:Provider"] = "Fake",
                ["AI:ApiKey"] = "",
                ["Stripe:SecretKey"] = ""
            });
        });
        builder.ConfigureServices(services =>
        {
            services.RemoveAll<IEmailService>();
            services.AddSingleton<IEmailService>(Email);
            services.RemoveAll<IBlobService>();
            services.AddSingleton<IBlobService, FakeBlobService>();
        });
    }

    // ── data helpers ─────────────────────────────────────────────────────────
    public async Task<int> CreateTenantAsync(string name, bool active = true)
    {
        using var scope = Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var tenant = new Tenant
        {
            CompanyName = name,
            SubscriptionPlan = "Trial",
            SubscriptionExpiresAt = DateTime.UtcNow.AddDays(30),
            IsActive = active
        };
        db.Tenants.Add(tenant);
        await db.SaveChangesAsync();
        return tenant.Id;
    }

    public async Task<string> CreateUserAsync(int tenantId, string email, string password = TestPassword,
        bool active = true, string role = "CEO", string fullName = "Test User")
    {
        using var scope = Services.CreateScope();
        var users = scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>();
        var user = new AppUser
        {
            UserName = $"{email}_{tenantId}",
            Email = email,
            FullName = fullName,
            TenantId = tenantId,
            IsActive = active
        };
        var result = await users.CreateAsync(user, password);
        if (!result.Succeeded) throw new InvalidOperationException(string.Join(", ", result.Errors.Select(e => e.Description)));
        var roleResult = await users.AddToRoleAsync(user, role);
        if (!roleResult.Succeeded) throw new InvalidOperationException(string.Join(", ", roleResult.Errors.Select(e => e.Description)));
        return user.Id;
    }

    public static string UniqueEmail(string prefix = "user") => $"{prefix}.{Guid.NewGuid():N}@test.local";

    public async Task<(HttpResponseMessage Response, JsonElement Body)> PostJsonAsync(HttpClient client, string url, object payload, string? bearer = null)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, url) { Content = JsonContent.Create(payload) };
        if (bearer != null) request.Headers.Authorization = new("Bearer", bearer);
        var response = await client.SendAsync(request);
        return (response, await ReadJsonAsync(response));
    }

    public async Task<(HttpResponseMessage Response, JsonElement Body)> GetJsonAsync(HttpClient client, string url, string? bearer = null)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, url);
        if (bearer != null) request.Headers.Authorization = new("Bearer", bearer);
        var response = await client.SendAsync(request);
        return (response, await ReadJsonAsync(response));
    }

    private static async Task<JsonElement> ReadJsonAsync(HttpResponseMessage response)
    {
        var text = await response.Content.ReadAsStringAsync();
        if (string.IsNullOrWhiteSpace(text)) return default;
        try { return JsonDocument.Parse(text).RootElement.Clone(); }
        catch (JsonException) { return default; }
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        if (!disposing) return;
        try
        {
            SqlConnection.ClearAllPools();
            using var conn = new SqlConnection(_masterConnection);
            conn.Open();
            using var cmd = conn.CreateCommand();
            cmd.CommandText = $"IF DB_ID(N'{_dbName}') IS NOT NULL BEGIN ALTER DATABASE [{_dbName}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [{_dbName}]; END";
            cmd.ExecuteNonQuery();
        }
        catch
        {
            // Best-effort cleanup of the throw-away database.
        }
    }
}

[CollectionDefinition("api")]
public class ApiCollection : ICollectionFixture<FzpFactory> { }

public static class JsonExtensions
{
    public static string Str(this JsonElement e, string name)
        => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString()! : "";

    public static bool Bool(this JsonElement e, string name)
        => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.True;
}
