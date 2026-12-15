using Microsoft.IdentityModel.Tokens;
using FieldZenPro.Application.Interfaces;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;

namespace FieldZenPro.Infrastructure.Services
{
    public class TokenService : ITokenService
    {
        public const string TempPurpose = "tenant_select";
        private readonly JwtOptions _options;

        public TokenService(JwtOptions options)
        {
            _options = options;
        }

        public TimeSpan AccessTokenLifetime => _options.AccessTokenLifetime;

        public string CreateAccessToken(IEnumerable<Claim> claims, TimeSpan? lifetime = null)
        {
            var descriptor = new SecurityTokenDescriptor
            {
                Subject = new ClaimsIdentity(claims),
                Expires = DateTime.UtcNow.Add(lifetime ?? _options.AccessTokenLifetime),
                SigningCredentials = new SigningCredentials(_options.SigningKey, SecurityAlgorithms.HmacSha256Signature),
                Issuer = _options.Issuer,
                Audience = _options.Audience
            };
            var handler = new JwtSecurityTokenHandler();
            return handler.WriteToken(handler.CreateToken(descriptor));
        }

        public string CreateTempToken(string email, IEnumerable<int> allowedTenantIds)
        {
            var claims = new List<Claim>
            {
                new Claim(ClaimTypes.Email, email),
                new Claim("purpose", TempPurpose),
                new Claim("allowed_tenants", string.Join(",", allowedTenantIds))
            };
            return CreateAccessToken(claims, TimeSpan.FromMinutes(10));
        }

        public (string Email, IReadOnlyList<int> AllowedTenantIds) ReadTempToken(string tempToken)
        {
            var handler = new JwtSecurityTokenHandler();
            var principal = handler.ValidateToken(tempToken, _options.ToValidationParameters(), out _);

            if (principal.FindFirst("purpose")?.Value != TempPurpose)
                throw new SecurityTokenException("Not a tenant selection token.");

            var email = principal.FindFirst(ClaimTypes.Email)?.Value
                        ?? principal.FindFirst("email")?.Value
                        ?? throw new SecurityTokenException("Token does not contain an email claim.");

            var allowed = (principal.FindFirst("allowed_tenants")?.Value ?? string.Empty)
                .Split(',', StringSplitOptions.RemoveEmptyEntries)
                .Select(s => int.TryParse(s, out var id) ? id : -1)
                .Where(id => id > 0)
                .ToList();

            return (email, allowed);
        }

        public string GenerateRefreshToken()
        {
            var bytes = RandomNumberGenerator.GetBytes(48);
            return Convert.ToBase64String(bytes).Replace('+', '-').Replace('/', '_').TrimEnd('=');
        }

        public string HashToken(string token)
        {
            var hash = SHA256.HashData(Encoding.UTF8.GetBytes(token));
            return Convert.ToHexString(hash);
        }
    }
}
