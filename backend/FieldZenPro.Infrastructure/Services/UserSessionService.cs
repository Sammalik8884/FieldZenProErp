using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Entities;
using FieldZenPro.Infrastructure.Persistence;

namespace FieldZenPro.Infrastructure.Services
{
    public class UserSessionService : ISessionService
    {
        private static readonly TimeSpan SessionLifetime = TimeSpan.FromDays(30);
        private static readonly TimeSpan ConcurrentRefreshGrace = TimeSpan.FromSeconds(20);
        private static readonly TimeSpan ActiveCacheTtl = TimeSpan.FromSeconds(30);

        private readonly ApplicationDbContext _db;
        private readonly ITokenService _tokens;
        private readonly IMemoryCache _cache;
        private readonly ISyncNotifier _notifier;

        public UserSessionService(ApplicationDbContext db, ITokenService tokens, IMemoryCache cache, ISyncNotifier notifier)
        {
            _notifier = notifier;
            _db = db;
            _tokens = tokens;
            _cache = cache;
        }

        private static string CacheKey(Guid id) => $"fzp:session:{id}";

        public async Task<SessionTokens> CreateAsync(string userId, int tenantId, string? ip, string? userAgent, bool isImpersonation = false)
        {
            var refresh = _tokens.GenerateRefreshToken();
            var now = DateTime.UtcNow;

            if (!isImpersonation && tenantId > 0)
                await EnforceSessionLimitAsync(userId, tenantId, now);
            var session = new UserSession
            {
                Id = Guid.NewGuid(),
                UserId = userId,
                TenantId = tenantId,
                RefreshTokenHash = _tokens.HashToken(refresh),
                CreatedAt = now,
                LastUsedAt = now,
                ExpiresAt = now.Add(isImpersonation ? TimeSpan.FromHours(1) : SessionLifetime),
                Ip = Truncate(ip, 64),
                UserAgent = Truncate(userAgent, 256),
                IsImpersonation = isImpersonation
            };
            _db.UserSessions.Add(session);
            await _db.SaveChangesAsync();
            return new SessionTokens { SessionId = session.Id, RefreshToken = refresh };
        }

        /// <summary>Keeps at most MaxSessionsPerUser sign-ins per user: the oldest ones are ended (and told) when a new one starts.</summary>
        private async Task EnforceSessionLimitAsync(string userId, int tenantId, DateTime now)
        {
            var maxSessions = await _db.Tenants.AsNoTracking().Where(t => t.Id == tenantId).Select(t => t.MaxSessionsPerUser).FirstOrDefaultAsync();
            if (maxSessions <= 0) maxSessions = 3;

            var active = await _db.UserSessions.AsNoTracking()
                .Where(s => s.UserId == userId && s.TenantId == tenantId && !s.IsImpersonation && s.RevokedAt == null && s.ExpiresAt > now)
                .OrderBy(s => s.CreatedAt)
                .Select(s => s.Id)
                .ToListAsync();

            var toEvict = active.Count - maxSessions + 1; // room for the session being created
            if (toEvict <= 0) return;

            foreach (var oldId in active.Take(toEvict))
            {
                await RevokeAsync(oldId, "max_sessions_exceeded");
                try { await _notifier.NotifyUserAsync(userId, "SessionRevoked", new { sessionId = oldId, reason = "max_sessions_exceeded" }); }
                catch { /* the push is a courtesy; the session is already ended server-side */ }
            }
        }
        public async Task<RefreshResult> RotateAsync(string refreshToken, string? ip, string? userAgent)
        {
            if (string.IsNullOrWhiteSpace(refreshToken))
                return new RefreshResult { Error = "invalid_refresh_token" };

            var hash = _tokens.HashToken(refreshToken);
            var now = DateTime.UtcNow;

            var session = await _db.UserSessions.AsNoTracking().FirstOrDefaultAsync(s => s.RefreshTokenHash == hash);
            if (session == null)
            {
                // Was this a previously-rotated token? Either two tabs raced (harmless) or the token was stolen.
                var reused = await _db.UserSessions.AsNoTracking().FirstOrDefaultAsync(s => s.PreviousTokenHash == hash);
                if (reused != null && reused.RevokedAt == null)
                {
                    if (now - reused.LastUsedAt <= ConcurrentRefreshGrace)
                        return new RefreshResult { Error = "concurrent_refresh" };

                    await RevokeAsync(reused.Id, "refresh_token_reuse");
                }
                return new RefreshResult { Error = "invalid_refresh_token" };
            }

            if (session.RevokedAt != null) return new RefreshResult { Error = "session_revoked" };
            if (session.ExpiresAt <= now) return new RefreshResult { Error = "session_expired" };
            if (session.IsImpersonation) return new RefreshResult { Error = "invalid_refresh_token" };

            var newToken = _tokens.GenerateRefreshToken();
            var newHash = _tokens.HashToken(newToken);
            var newExpiry = now.Add(SessionLifetime);

            // Atomic compare-and-swap: only one concurrent caller can win this rotation.
            var rows = await _db.UserSessions
                .Where(s => s.Id == session.Id && s.RefreshTokenHash == hash && s.RevokedAt == null)
                .ExecuteUpdateAsync(set => set
                    .SetProperty(s => s.PreviousTokenHash, hash)
                    .SetProperty(s => s.RefreshTokenHash, newHash)
                    .SetProperty(s => s.LastUsedAt, now)
                    .SetProperty(s => s.ExpiresAt, newExpiry)
                    .SetProperty(s => s.Ip, Truncate(ip, 64))
                    .SetProperty(s => s.UserAgent, Truncate(userAgent, 256)));

            if (rows == 0) return new RefreshResult { Error = "concurrent_refresh" };

            return new RefreshResult
            {
                Success = true,
                SessionId = session.Id,
                UserId = session.UserId,
                RefreshToken = newToken
            };
        }

        public async Task<bool> IsActiveAsync(Guid sessionId)
        {
            if (_cache.TryGetValue(CacheKey(sessionId), out bool cached)) return cached;

            var now = DateTime.UtcNow;
            var active = await _db.UserSessions.AsNoTracking()
                .AnyAsync(s => s.Id == sessionId && s.RevokedAt == null && s.ExpiresAt > now);

            if (active) _cache.Set(CacheKey(sessionId), true, ActiveCacheTtl);
            return active;
        }

        public async Task RevokeAsync(Guid sessionId, string reason)
        {
            var now = DateTime.UtcNow;
            await _db.UserSessions
                .Where(s => s.Id == sessionId && s.RevokedAt == null)
                .ExecuteUpdateAsync(set => set
                    .SetProperty(s => s.RevokedAt, now)
                    .SetProperty(s => s.RevokeReason, Truncate(reason, 100)));
            _cache.Remove(CacheKey(sessionId));
        }

        public async Task RevokeAllForUserAsync(string userId, string reason)
        {
            var now = DateTime.UtcNow;
            var ids = await _db.UserSessions.AsNoTracking()
                .Where(s => s.UserId == userId && s.RevokedAt == null)
                .Select(s => s.Id).ToListAsync();

            await _db.UserSessions
                .Where(s => s.UserId == userId && s.RevokedAt == null)
                .ExecuteUpdateAsync(set => set
                    .SetProperty(s => s.RevokedAt, now)
                    .SetProperty(s => s.RevokeReason, Truncate(reason, 100)));

            foreach (var id in ids) _cache.Remove(CacheKey(id));
        }

        private static string? Truncate(string? v, int max) => v == null ? null : (v.Length <= max ? v : v[..max]);
    }
}
