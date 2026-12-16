using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace FieldZenPro.Application.DTOs
{
   public class AuthResponse
    {
        public string Token { get; set; } = string.Empty;
        public string Email { get; set; } = string.Empty;
        public string FullName { get; set; } = string.Empty;
        public string Designation { get; set; } = string.Empty;
        public List<string> Roles { get; set; }
        public List<string> Capabilities { get; set; } = new();
        public string CompanyName { get; set; } = string.Empty;
        public int PlanFeatures { get; set; }

        /// <summary>Opaque rotating refresh token. Store it securely and exchange it at /api/Auth/refresh.</summary>
        public string? RefreshToken { get; set; }
        /// <summary>Access token lifetime in seconds.</summary>
        public int ExpiresInSeconds { get; set; }

        // Multi-Tenant Step 2 Support
        public bool RequiresTenantSelection { get; set; }
        public string TempToken { get; set; }
        public List<TenantInfo> Tenants { get; set; }
    }

    public class TenantInfo
    {
        public int TenantId { get; set; }
        public string CompanyName { get; set; }
        public string UserId { get; set; }
    }

    public class RefreshRequest
    {
        public string RefreshToken { get; set; } = string.Empty;
    }

    public class LogoutRequest
    {
        public string? RefreshToken { get; set; }
    }
}
