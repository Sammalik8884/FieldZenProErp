using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using FieldZenPro.Infrastructure.Services;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Entities;
using FieldZenPro.Infrastructure.Persistence;
using System.Security.Claims;

namespace FieldZenPro.Api.Controllers
{
    /// <summary>
    /// Platform-owner tooling (cross-company). Interim version: owner-only, uses the caller's own login,
    /// every impersonation is a revocable, time-limited, audited session. Replaced by the full
    /// platform Control Center in a later phase.
    /// </summary>
    [Route("api/supergate")]
    [ApiController]
    [Authorize]
    public class SuperGateController : ControllerBase
    {
        private readonly UserManager<AppUser> _userManager;
        private readonly ApplicationDbContext _db;
        private readonly IPlatformAccess _platform;
        private readonly ITokenService _tokens;
        private readonly ISessionService _sessions;
        private readonly ISubscriptionService _subscriptions;

        public SuperGateController(
            UserManager<AppUser> userManager,
            ApplicationDbContext db,
            IPlatformAccess platform,
            ITokenService tokens,
            ISessionService sessions,
            ISubscriptionService subscriptions)
        {
            _userManager = userManager;
            _db = db;
            _platform = platform;
            _tokens = tokens;
            _sessions = sessions;
            _subscriptions = subscriptions;
        }

        private string? CallerEmail => User.FindFirstValue(ClaimTypes.Email) ?? User.FindFirstValue("email");
        private bool CallerIsOwner => !User.HasClaim("SuperAdminImpersonation", "true") && _platform.IsPlatformOwner(CallerEmail);

        /// <summary>Lets the UI decide whether to show the page at all.</summary>
        [HttpGet("me")]
        public IActionResult Me() => Ok(new { isOwner = CallerIsOwner });

        /// <summary>All active users across all companies (platform owners only).</summary>
        [HttpGet("users")]
        public async Task<IActionResult> GetUsers()
        {
            if (!CallerIsOwner) return Forbid();

            var users = await (from u in _db.Users.AsNoTracking()
                               join t in _db.Tenants.AsNoTracking() on u.TenantId equals t.Id into tj
                               from t in tj.DefaultIfEmpty()
                               where u.IsActive
                               orderby t.CompanyName, u.FullName
                               select new
                               {
                                   id = u.Id,
                                   fullName = u.FullName,
                                   email = u.Email,
                                   designation = u.Designation,
                                   tenantId = u.TenantId,
                                   companyName = t != null ? t.CompanyName : "(no company)"
                               }).ToListAsync();

            return Ok(users);
        }

        /// <summary>Signs the owner in as another user. Time-limited (60 min), revocable, audited.</summary>
        [HttpPost("impersonate")]
        public async Task<IActionResult> Impersonate([FromBody] ImpersonateRequest request)
        {
            if (!CallerIsOwner) return Forbid();
            if (request == null || string.IsNullOrWhiteSpace(request.UserId))
                return BadRequest(new { error = "userId is required." });

            var user = await _db.Users.FirstOrDefaultAsync(u => u.Id == request.UserId && u.TenantId == request.TenantId);
            if (user == null) return NotFound(new { error = "User not found." });

            var roles = await _userManager.GetRolesAsync(user);
            var ownerEmail = CallerEmail ?? "unknown";

            var session = await _sessions.CreateAsync(
                user.Id, user.TenantId,
                HttpContext.Connection.RemoteIpAddress?.ToString(),
                Request.Headers["User-Agent"].ToString(),
                isImpersonation: true);

            var claims = new List<Claim>
            {
                new Claim(ClaimTypes.NameIdentifier, user.Id),
                new Claim(ClaimTypes.Email, user.Email ?? ""),
                new Claim("email", user.Email ?? ""),
                new Claim(ClaimTypes.Name, user.FullName ?? ""),
                new Claim("FullName", user.FullName ?? ""),
                new Claim("TenantId", user.TenantId.ToString()),
                new Claim("sid", session.SessionId.ToString()),
                new Claim("SuperAdminImpersonation", "true"),
                new Claim("impersonatedBy", ownerEmail)
            };
            claims.AddRange(roles.Select(r => new Claim(ClaimTypes.Role, r)));

            var token = _tokens.CreateAccessToken(claims, TimeSpan.FromMinutes(60));

            // Audit trail: who impersonated whom, when and why.
            _db.AuditLogs.Add(new AuditLog
            {
                TenantId = user.TenantId,
                EntityName = "Impersonation",
                EntityId = 0,
                Action = "Impersonate",
                UserId = User.FindFirstValue(ClaimTypes.NameIdentifier) ?? ownerEmail,
                Details = $"{ownerEmail} signed in as {user.Email} (tenant {user.TenantId}). Reason: {request.Reason ?? "(none given)"}",
                Timestamp = DateTime.UtcNow
            });
            await _db.SaveChangesAsync();

            int planFeatures = user.TenantId > 0 ? (int)await _subscriptions.GetPlanFeaturesAsync(user.TenantId) : 0;

            return Ok(new
            {
                token,
                email = user.Email,
                fullName = user.FullName,
                designation = user.Designation,
                roles,
                planFeatures = int.MaxValue, // owners see every feature while supporting a customer
                actualPlanFeatures = planFeatures
            });
        }
    }

    public class ImpersonateRequest
    {
        public int TenantId { get; set; }
        public string UserId { get; set; } = string.Empty;
        public string? Reason { get; set; }
    }
}
