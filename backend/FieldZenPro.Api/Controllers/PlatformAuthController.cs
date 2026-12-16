using System;
using System.Collections.Generic;
using System.IdentityModel.Tokens.Jwt;
using System.Linq;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Entities;
using FieldZenPro.Domain.Entities.Platform;
using FieldZenPro.Infrastructure.Persistence;
using FieldZenPro.Infrastructure.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;

namespace FieldZenPro.Api.Controllers
{
    [Route("api/platform/auth")]
    [ApiController]
    public class PlatformAuthController : ControllerBase
    {
        public const string TotpProtectorPurpose = "FieldZenPro.PlatformTotp.v1";
        private static readonly TimeSpan PlatformJwtLifetime = TimeSpan.FromHours(2);

        private readonly UserManager<AppUser> _userManager;
        private readonly ApplicationDbContext _db;
        private readonly IPlatformAccess _platformAccess;
        private readonly ITokenService _tokens;
        private readonly ISessionService _sessions;
        private readonly JwtOptions _jwtOptions;
        private readonly IDataProtector _protector;

        public PlatformAuthController(
            UserManager<AppUser> userManager,
            ApplicationDbContext db,
            IPlatformAccess platformAccess,
            ITokenService tokens,
            ISessionService sessions,
            JwtOptions jwtOptions,
            IDataProtectionProvider dataProtectionProvider)
        {
            _userManager = userManager;
            _db = db;
            _platformAccess = platformAccess;
            _tokens = tokens;
            _sessions = sessions;
            _jwtOptions = jwtOptions;
            _protector = dataProtectionProvider.CreateProtector(TotpProtectorPurpose);
        }

        private string? ClientIp() => HttpContext.Connection.RemoteIpAddress?.ToString();
        private string? UserAgent() => Request.Headers["User-Agent"].ToString();

        [HttpPost("login")]
        [AllowAnonymous]
        [EnableRateLimiting("auth")]
        public async Task<IActionResult> Login([FromBody] PlatformLoginRequest? request)
        {
            var rawEmail = (request?.Email ?? string.Empty).Trim();
            var password = request?.Password ?? string.Empty;

            if (rawEmail.Length == 0 || password.Length == 0 || !_platformAccess.IsOwner(rawEmail))
            {
                _ = _userManager.PasswordHasher.HashPassword(new AppUser(), password.Length > 0 ? password : "dummy-password");
                return Unauthorized(new { error = "Invalid credentials.", code = "invalid_credentials" });
            }

            var normEmail = rawEmail.ToLowerInvariant();
            var upperEmail = rawEmail.ToUpperInvariant();

            var candidates = await _db.Users
                .Where(u => u.Email != null && u.Email.ToLower() == normEmail && u.IsActive)
                .ToListAsync();

            if (candidates.Count == 0)
            {
                _ = _userManager.PasswordHasher.HashPassword(new AppUser(), password);
                return Unauthorized(new { error = "Invalid credentials.", code = "invalid_credentials" });
            }

            bool matched = false;
            foreach (var candidate in candidates)
            {
                if (await _userManager.IsLockedOutAsync(candidate)) continue;
                if (await _userManager.CheckPasswordAsync(candidate, password))
                {
                    matched = true;
                    await _userManager.ResetAccessFailedCountAsync(candidate);
                    break;
                }
            }

            if (!matched)
            {
                return Unauthorized(new { error = "Invalid credentials.", code = "invalid_credentials" });
            }

            var now = DateTime.UtcNow;
            var sec = await _db.PlatformAdminSecurities.FirstOrDefaultAsync(s => s.Email == upperEmail);
            if (sec != null && sec.LockoutUntil.HasValue && sec.LockoutUntil.Value > now)
            {
                return StatusCode(StatusCodes.Status429TooManyRequests, new
                {
                    error = "Too many failed authenticator attempts. Please try again in 15 minutes.",
                    code = "totp_locked",
                    lockoutUntil = sec.LockoutUntil
                });
            }

            if (sec == null || sec.TotpConfirmedAt == null)
            {
                var secretBase32 = TotpHelper.GenerateSecretBase32(20);
                var protectedSecret = _protector.Protect(secretBase32);

                if (sec == null)
                {
                    sec = new PlatformAdminSecurity
                    {
                        Email = upperEmail,
                        ProtectedTotpSecret = protectedSecret,
                        RecoveryCodeHashesJson = "[]",
                        CreatedAt = now
                    };
                    _db.PlatformAdminSecurities.Add(sec);
                }
                else
                {
                    sec.ProtectedTotpSecret = protectedSecret;
                    sec.TotpConfirmedAt = null;
                }

                await _db.SaveChangesAsync();

                var enrollmentToken = _tokens.CreateAccessToken(new[]
                {
                    new Claim("purpose", "platform_totp_enroll"),
                    new Claim(ClaimTypes.Email, normEmail)
                }, TimeSpan.FromMinutes(10));

                var otpauthUri = $"otpauth://totp/FieldZenPro:{Uri.EscapeDataString(normEmail)}?secret={secretBase32}&issuer=FieldZenPro";

                return Ok(new
                {
                    status = "enroll_totp",
                    enrollmentToken,
                    secretBase32,
                    otpauthUri,
                    email = normEmail
                });
            }

            var challengeToken = _tokens.CreateAccessToken(new[]
            {
                new Claim("purpose", "platform_totp_verify"),
                new Claim(ClaimTypes.Email, normEmail)
            }, TimeSpan.FromMinutes(5));

            return Ok(new
            {
                status = "require_totp",
                challengeToken,
                email = normEmail
            });
        }

        [HttpPost("confirm-totp")]
        [AllowAnonymous]
        [EnableRateLimiting("auth")]
        public async Task<IActionResult> ConfirmTotp([FromBody] PlatformConfirmTotpRequest? request)
        {
            if (request == null || string.IsNullOrWhiteSpace(request.EnrollmentToken) || string.IsNullOrWhiteSpace(request.Code))
                return Unauthorized(new { error = "Enrollment token and authenticator code are required.", code = "invalid_totp" });

            var email = ValidatePurposeToken(request.EnrollmentToken, "platform_totp_enroll");
            if (string.IsNullOrWhiteSpace(email) || !_platformAccess.IsOwner(email))
                return Unauthorized(new { error = "Enrollment session expired. Please sign in again.", code = "invalid_token" });

            var normEmail = email.Trim().ToLowerInvariant();
            var upperEmail = email.Trim().ToUpperInvariant();
            var now = DateTime.UtcNow;

            var sec = await _db.PlatformAdminSecurities.FirstOrDefaultAsync(s => s.Email == upperEmail);
            if (sec == null || string.IsNullOrWhiteSpace(sec.ProtectedTotpSecret))
                return Unauthorized(new { error = "Enrollment session not found.", code = "invalid_token" });

            if (sec.LockoutUntil.HasValue && sec.LockoutUntil.Value > now)
            {
                return StatusCode(StatusCodes.Status429TooManyRequests, new
                {
                    error = "Too many failed authenticator attempts. Please try again in 15 minutes.",
                    code = "totp_locked",
                    lockoutUntil = sec.LockoutUntil
                });
            }

            string secretBase32;
            try
            {
                secretBase32 = _protector.Unprotect(sec.ProtectedTotpSecret);
            }
            catch
            {
                return Unauthorized(new { error = "Enrollment secret could not be read. Please restart login.", code = "invalid_token" });
            }

            if (!TotpHelper.VerifyCode(secretBase32, request.Code))
            {
                return await RecordFailedAttemptAsync(sec, now);
            }

            var recoveryCodes = TotpHelper.GenerateRecoveryCodes(10);
            var hashes = recoveryCodes.Select(TotpHelper.HashRecoveryCode).ToList();

            sec.TotpConfirmedAt = now;
            sec.LastLoginAt = now;
            sec.FailedAttempts = 0;
            sec.LockoutUntil = null;
            sec.RecoveryCodeHashesJson = JsonSerializer.Serialize(hashes);

            var session = await _sessions.CreateAsync($"platform:{normEmail}", 0, ClientIp(), UserAgent());
            var token = MintPlatformJwt(normEmail, session.SessionId);

            _db.PlatformAuditLogs.Add(new PlatformAuditLog
            {
                ActorEmail = normEmail,
                Action = "PLATFORM_TOTP_ENROLLED",
                TargetTenantId = null,
                TargetCompanyName = "Platform",
                DetailsJson = JsonSerializer.Serialize(new { email = normEmail }),
                IpAddress = ClientIp(),
                CreatedAt = now
            });

            await _db.SaveChangesAsync();

            return Ok(new
            {
                token,
                email = normEmail,
                expiresInSeconds = (int)PlatformJwtLifetime.TotalSeconds,
                recoveryCodes
            });
        }

        [HttpPost("verify-totp")]
        [AllowAnonymous]
        [EnableRateLimiting("auth")]
        public async Task<IActionResult> VerifyTotp([FromBody] PlatformVerifyTotpRequest? request)
        {
            if (request == null || string.IsNullOrWhiteSpace(request.ChallengeToken) || string.IsNullOrWhiteSpace(request.Code))
                return Unauthorized(new { error = "Challenge token and authenticator code are required.", code = "invalid_totp" });

            var email = ValidatePurposeToken(request.ChallengeToken, "platform_totp_verify");
            if (string.IsNullOrWhiteSpace(email) || !_platformAccess.IsOwner(email))
                return Unauthorized(new { error = "Challenge expired. Please sign in again.", code = "invalid_token" });

            var normEmail = email.Trim().ToLowerInvariant();
            var upperEmail = email.Trim().ToUpperInvariant();
            var now = DateTime.UtcNow;

            var sec = await _db.PlatformAdminSecurities.FirstOrDefaultAsync(s => s.Email == upperEmail);
            if (sec == null || sec.TotpConfirmedAt == null || string.IsNullOrWhiteSpace(sec.ProtectedTotpSecret))
                return Unauthorized(new { error = "TOTP is not enrolled for this account.", code = "invalid_token" });

            if (sec.LockoutUntil.HasValue && sec.LockoutUntil.Value > now)
            {
                return StatusCode(StatusCodes.Status429TooManyRequests, new
                {
                    error = "Too many failed authenticator attempts. Please try again in 15 minutes.",
                    code = "totp_locked",
                    lockoutUntil = sec.LockoutUntil
                });
            }

            string secretBase32;
            try
            {
                secretBase32 = _protector.Unprotect(sec.ProtectedTotpSecret);
            }
            catch
            {
                return Unauthorized(new { error = "Authenticator secret could not be verified.", code = "invalid_token" });
            }

            bool verified = TotpHelper.VerifyCode(secretBase32, request.Code);
            bool usedRecoveryCode = false;

            if (!verified)
            {
                var hashes = DeserializeRecoveryHashes(sec.RecoveryCodeHashesJson);
                var candidateHash = TotpHelper.HashRecoveryCode(request.Code);
                var candidateBytes = Encoding.UTF8.GetBytes(candidateHash);

                int matchIndex = -1;
                for (int i = 0; i < hashes.Count; i++)
                {
                    var existingBytes = Encoding.UTF8.GetBytes(hashes[i]);
                    if (existingBytes.Length == candidateBytes.Length &&
                        CryptographicOperations.FixedTimeEquals(existingBytes, candidateBytes))
                    {
                        matchIndex = i;
                        break;
                    }
                }

                if (matchIndex >= 0)
                {
                    hashes.RemoveAt(matchIndex);
                    sec.RecoveryCodeHashesJson = JsonSerializer.Serialize(hashes);
                    verified = true;
                    usedRecoveryCode = true;
                }
            }

            if (!verified)
            {
                return await RecordFailedAttemptAsync(sec, now);
            }

            sec.FailedAttempts = 0;
            sec.LockoutUntil = null;
            sec.LastLoginAt = now;

            var session = await _sessions.CreateAsync($"platform:{normEmail}", 0, ClientIp(), UserAgent());
            var token = MintPlatformJwt(normEmail, session.SessionId);

            _db.PlatformAuditLogs.Add(new PlatformAuditLog
            {
                ActorEmail = normEmail,
                Action = "PLATFORM_LOGIN",
                TargetTenantId = null,
                TargetCompanyName = "Platform",
                DetailsJson = JsonSerializer.Serialize(new { email = normEmail, usedRecoveryCode }),
                IpAddress = ClientIp(),
                CreatedAt = now
            });

            await _db.SaveChangesAsync();

            return Ok(new
            {
                token,
                email = normEmail,
                expiresInSeconds = (int)PlatformJwtLifetime.TotalSeconds
            });
        }

        [HttpGet("me")]
        [Authorize(Policy = "PlatformOwner")]
        public async Task<IActionResult> Me()
        {
            var email = (User.FindFirstValue(ClaimTypes.Email) ?? User.FindFirstValue("email") ?? string.Empty).Trim();
            var normEmail = email.ToLowerInvariant();
            var upperEmail = email.ToUpperInvariant();

            var sec = await _db.PlatformAdminSecurities.AsNoTracking()
                .FirstOrDefaultAsync(s => s.Email == upperEmail);

            return Ok(new
            {
                email = normEmail,
                lastLoginAt = sec?.LastLoginAt,
                totpConfirmedAt = sec?.TotpConfirmedAt
            });
        }

        [HttpPost("logout")]
        [Authorize(Policy = "PlatformOwner")]
        public async Task<IActionResult> Logout()
        {
            var sidValue = User.FindFirstValue("sid");
            if (Guid.TryParse(sidValue, out var sid))
            {
                await _sessions.RevokeAsync(sid, "platform_logout");
            }
            return Ok(new { message = "Signed out." });
        }

        private string MintPlatformJwt(string normEmail, Guid sessionId)
        {
            var claims = new[]
            {
                new Claim("scope", "platform"),
                new Claim("sid", sessionId.ToString()),
                new Claim(ClaimTypes.Email, normEmail),
                new Claim("email", normEmail),
                new Claim(ClaimTypes.NameIdentifier, $"platform:{normEmail}")
            };
            return _tokens.CreateAccessToken(claims, PlatformJwtLifetime);
        }

        private string? ValidatePurposeToken(string token, string expectedPurpose)
        {
            try
            {
                var handler = new JwtSecurityTokenHandler();
                var principal = handler.ValidateToken(token, _jwtOptions.ToValidationParameters(), out _);
                if (principal.FindFirst("purpose")?.Value != expectedPurpose)
                    return null;
                return principal.FindFirstValue(ClaimTypes.Email) ?? principal.FindFirstValue("email");
            }
            catch
            {
                return null;
            }
        }

        private async Task<IActionResult> RecordFailedAttemptAsync(PlatformAdminSecurity sec, DateTime now)
        {
            sec.FailedAttempts++;
            if (sec.FailedAttempts >= 5)
            {
                sec.LockoutUntil = now.AddMinutes(15);
                sec.FailedAttempts = 0;
                await _db.SaveChangesAsync();
                return StatusCode(StatusCodes.Status429TooManyRequests, new
                {
                    error = "Too many failed authenticator attempts. Account locked for 15 minutes.",
                    code = "totp_locked",
                    lockoutUntil = sec.LockoutUntil
                });
            }

            await _db.SaveChangesAsync();
            return Unauthorized(new { error = "Invalid authenticator code.", code = "invalid_totp" });
        }

        private static List<string> DeserializeRecoveryHashes(string? json)
        {
            if (string.IsNullOrWhiteSpace(json)) return new List<string>();
            try
            {
                return JsonSerializer.Deserialize<List<string>>(json) ?? new List<string>();
            }
            catch
            {
                return new List<string>();
            }
        }
    }

    public class PlatformLoginRequest
    {
        public string Email { get; set; } = string.Empty;
        public string Password { get; set; } = string.Empty;
    }

    public class PlatformConfirmTotpRequest
    {
        public string EnrollmentToken { get; set; } = string.Empty;
        public string Code { get; set; } = string.Empty;
    }

    public class PlatformVerifyTotpRequest
    {
        public string ChallengeToken { get; set; } = string.Empty;
        public string Code { get; set; } = string.Empty;
    }
}
