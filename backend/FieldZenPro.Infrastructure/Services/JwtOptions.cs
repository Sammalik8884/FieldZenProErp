using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using Microsoft.IdentityModel.Tokens;
using System.Text;

namespace FieldZenPro.Infrastructure.Services
{
    /// <summary>
    /// The one place JWT settings are read. Every token issuer/validator in the system uses this class,
    /// so the signing key, issuer and audience can never drift apart again.
    /// </summary>
    public class JwtOptions
    {
        // TODO(security): remove once JwtSettings__Key is configured in every environment.
        // This value is kept ONLY so already-deployed environments that relied on the old hard-coded
        // fallback keep working during the rollout. It is logged as CRITICAL on every boot when used.
        private const string LegacyFallbackKey = "ThisIsMySecretKeyForMyTechERPProject123!";
        private const string Placeholder = "CONFIGURE_IN_AZURE_APP_SERVICE";

        public string Key { get; }
        public bool UsingLegacyFallbackKey { get; }
        public string Issuer { get; }
        public string Audience { get; }
        public TimeSpan AccessTokenLifetime { get; }

        /// <summary>Issuers accepted when validating (current + legacy names so nobody is logged out by the rename).</summary>
        public string[] ValidIssuers { get; }
        public string[] ValidAudiences { get; }

        public SymmetricSecurityKey SigningKey => new SymmetricSecurityKey(Encoding.UTF8.GetBytes(Key));

        public JwtOptions(IConfiguration configuration, ILogger<JwtOptions>? logger = null)
        {
            var configured = configuration["JwtSettings:Key"];
            if (string.IsNullOrWhiteSpace(configured) || configured == Placeholder)
            {
                Key = LegacyFallbackKey;
                UsingLegacyFallbackKey = true;
                logger?.LogCritical("JwtSettings:Key is NOT configured. Using the legacy built-in signing key. " +
                                    "Set the JwtSettings__Key application setting to a new random secret (>= 32 chars) immediately.");
            }
            else
            {
                Key = configured;
                if (Key.Length < 32)
                    logger?.LogWarning("JwtSettings:Key is shorter than 32 characters. Use a longer random secret.");
            }

            Issuer = Pick(configuration["JwtSettings:Issuer"], "FieldZenPro");
            Audience = Pick(configuration["JwtSettings:Audience"], "FieldZenPro_Users");

            ValidIssuers = new[] { Issuer, "FieldZenPro", "MyTechERP" }.Distinct().ToArray();
            ValidAudiences = new[] { Audience, "FieldZenPro_Users", "MyTechERP_Users" }.Distinct().ToArray();

            var minutes = 60d;
            if (double.TryParse(configuration["JwtSettings:DurationInMinutes"], out var m) && m > 0) minutes = m;
            AccessTokenLifetime = TimeSpan.FromMinutes(minutes);
        }

        private static string Pick(string? value, string fallback)
            => string.IsNullOrWhiteSpace(value) || value == Placeholder ? fallback : value;

        public TokenValidationParameters ToValidationParameters(bool validateLifetime = true) => new()
        {
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = SigningKey,
            ValidateIssuer = true,
            ValidIssuers = ValidIssuers,
            ValidateAudience = true,
            ValidAudiences = ValidAudiences,
            ValidateLifetime = validateLifetime,
            ClockSkew = TimeSpan.FromSeconds(30),
            // keep "sub"/"email"/"role" claim names untouched so ClaimTypes mapping stays as before
        };
    }
}
