using System;

namespace FieldZenPro.Domain.Entities
{
    /// <summary>
    /// A server-side login session. The access token carries the session id (sid claim);
    /// the refresh token is stored only as a SHA-256 hash. Revoking a session logs the user out
    /// everywhere that session was used. Intentionally NOT a BaseEntity (no tenant query filter),
    /// because sessions are validated before the tenant context is known.
    /// </summary>
    public class UserSession
    {
        public Guid Id { get; set; }
        public string UserId { get; set; } = string.Empty;
        public int TenantId { get; set; }

        public string RefreshTokenHash { get; set; } = string.Empty;
        public string? PreviousTokenHash { get; set; }

        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
        public DateTime LastUsedAt { get; set; } = DateTime.UtcNow;
        public DateTime ExpiresAt { get; set; }

        public DateTime? RevokedAt { get; set; }
        public string? RevokeReason { get; set; }

        public string? Ip { get; set; }
        public string? UserAgent { get; set; }
        public bool IsImpersonation { get; set; }
    }
}
