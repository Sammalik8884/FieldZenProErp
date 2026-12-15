namespace FieldZenPro.Application.Interfaces
{
    public class SessionTokens
    {
        public Guid SessionId { get; set; }
        public string RefreshToken { get; set; } = string.Empty;
    }

    public class RefreshResult
    {
        public bool Success { get; set; }
        public string? Error { get; set; }
        public Guid SessionId { get; set; }
        public string UserId { get; set; } = string.Empty;
        public string RefreshToken { get; set; } = string.Empty;
    }

    /// <summary>Server-side login sessions with rotating refresh tokens.</summary>
    public interface ISessionService
    {
        /// <summary>Creates a session and returns its id plus the (plain) refresh token.</summary>
        Task<SessionTokens> CreateAsync(string userId, int tenantId, string? ip, string? userAgent, bool isImpersonation = false);

        /// <summary>
        /// Rotates the refresh token. If an already-rotated (old) token is presented the whole session is revoked
        /// (token theft / reuse detection).
        /// </summary>
        Task<RefreshResult> RotateAsync(string refreshToken, string? ip, string? userAgent);

        /// <summary>True when the session exists, is not revoked and not expired.</summary>
        Task<bool> IsActiveAsync(Guid sessionId);

        Task RevokeAsync(Guid sessionId, string reason);
        Task RevokeAllForUserAsync(string userId, string reason);
    }
}
