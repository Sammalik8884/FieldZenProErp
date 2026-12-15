using System.Security.Claims;

namespace FieldZenPro.Application.Interfaces
{
    /// <summary>
    /// Single place that creates and validates every JWT the platform issues.
    /// </summary>
    public interface ITokenService
    {
        /// <summary>Creates a signed access token from the given claims.</summary>
        string CreateAccessToken(IEnumerable<Claim> claims, TimeSpan? lifetime = null);

        /// <summary>Short-lived token used between login step 1 and the tenant selection step.</summary>
        string CreateTempToken(string email, IEnumerable<int> allowedTenantIds);

        /// <summary>Validates a temp token and returns (email, allowed tenant ids). Throws on any failure.</summary>
        (string Email, IReadOnlyList<int> AllowedTenantIds) ReadTempToken(string tempToken);

        /// <summary>Opaque, high-entropy refresh token (returned to the client once).</summary>
        string GenerateRefreshToken();

        /// <summary>SHA-256 (hex) of a refresh token - this is the only form stored in the database.</summary>
        string HashToken(string token);

        /// <summary>Configured access-token lifetime.</summary>
        TimeSpan AccessTokenLifetime { get; }
    }
}
