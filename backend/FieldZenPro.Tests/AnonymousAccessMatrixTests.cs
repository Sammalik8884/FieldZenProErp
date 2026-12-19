using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using System.Net;
using System.Text.RegularExpressions;
using Xunit;

namespace FieldZenPro.Tests;

/// <summary>
/// Guards against the worst class of security bug: an endpoint that silently became public.
/// Every endpoint must require authentication unless it is on the explicit allowlist below.
/// </summary>
[Collection("api")]
public class AnonymousAccessMatrixTests
{
    private readonly FzpFactory _factory;

    public AnonymousAccessMatrixTests(FzpFactory factory) => _factory = factory;

    // Routes that are allowed to be called without a login. Adding to this list is a conscious security decision.
    private static readonly Regex[] Allowlist =
    {
        new(@"^api/auth/(login|login-step-two|register|refresh|logout|forgot-password|reset-password)$", RegexOptions.IgnoreCase),
        new(@"^api/platform/auth/(login|confirm-totp|verify-totp)$", RegexOptions.IgnoreCase),
        new(@"^api/stripewebhook", RegexOptions.IgnoreCase),
        new(@"^api/health$", RegexOptions.IgnoreCase),
        new(@"^api/hrm-integration/inbound-webhook$", RegexOptions.IgnoreCase),
    };

    private static bool IsAllowlisted(string route) => Allowlist.Any(r => r.IsMatch(route));

    private IEnumerable<RouteEndpoint> AllEndpoints()
        => _factory.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>();

    [Fact]
    public void Every_endpoint_requires_authentication_unless_allowlisted()
    {
        _ = _factory.Server; // make sure the host is built
        var offenders = new List<string>();

        foreach (var endpoint in AllEndpoints())
        {
            var route = (endpoint.RoutePattern.RawText ?? "").Trim('/');
            if (IsAllowlisted(route)) continue;

            var requiresAuth = endpoint.Metadata.GetOrderedMetadata<IAuthorizeData>().Any();
            var allowsAnonymous = endpoint.Metadata.GetMetadata<IAllowAnonymous>() != null;

            if (!requiresAuth || allowsAnonymous)
                offenders.Add($"{route}  [{string.Join(",", endpoint.Metadata.GetMetadata<HttpMethodMetadata>()?.HttpMethods ?? new List<string>())}]");
        }

        Assert.True(offenders.Count == 0,
            "These endpoints are reachable without logging in:\n  " + string.Join("\n  ", offenders));
    }

    [Fact]
    public async Task Unauthenticated_GET_requests_are_rejected_with_401()
    {
        var client = _factory.CreateClient();
        var failures = new List<string>();

        var getRoutes = AllEndpoints()
            .Where(e => e.Metadata.GetMetadata<HttpMethodMetadata>()?.HttpMethods.Contains("GET") == true)
            .Select(e => (e.RoutePattern.RawText ?? "").Trim('/'))
            .Where(r => r.Length > 0 && !r.Contains('{') && !IsAllowlisted(r) && !r.StartsWith("hubs/", StringComparison.OrdinalIgnoreCase))
            .Distinct()
            .ToList();

        Assert.NotEmpty(getRoutes);

        foreach (var route in getRoutes)
        {
            var response = await client.GetAsync("/" + route);
            if (response.StatusCode != HttpStatusCode.Unauthorized)
                failures.Add($"GET /{route} -> {(int)response.StatusCode}");
        }

        Assert.True(failures.Count == 0, "Expected 401 without a token:\n  " + string.Join("\n  ", failures));
    }

    [Fact]
    public async Task Health_endpoint_is_public()
    {
        var response = await _factory.CreateClient().GetAsync("/api/health");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Theory]
    [InlineData("/api/debug/migrations")]
    [InlineData("/api/debug/fix-dups")]
    [InlineData("/api/seeder/run")]
    [InlineData("/api/setup/run-sql")]
    [InlineData("/api/supergate/enter")]
    public async Task Removed_dangerous_endpoints_no_longer_exist(string url)
    {
        var client = _factory.CreateClient();
        var response = await client.GetAsync(url);
        // 404 (gone) or 405 (route exists only for another verb) - but never a success and never "works anonymously".
        Assert.True(response.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.MethodNotAllowed or HttpStatusCode.Unauthorized,
            $"{url} returned {(int)response.StatusCode}");
        var post = await client.PostAsync(url, null);
        Assert.True(post.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.MethodNotAllowed or HttpStatusCode.Unauthorized,
            $"POST {url} returned {(int)post.StatusCode}");
    }
}
