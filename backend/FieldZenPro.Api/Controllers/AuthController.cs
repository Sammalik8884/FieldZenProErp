using Microsoft.AspNetCore.Authorization; // 👈 Required for [Authorize]
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using FieldZenPro.Application.DTOs;
using FieldZenPro.Application.DTOs.CRM;
using FieldZenPro.Application.Exceptions;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Roles;
using System;
using System.Linq;
using System.Threading.Tasks;

namespace FieldZenPro.Api.Controllers
{
    [Route("api/[controller]")]
    [ApiController]
    public class AuthController : ControllerBase
    {
        private readonly IAuthService _authService;
        private readonly ICurrentUserService _currentUserService;
        private readonly IEmailService _emailService;
        private readonly IConfiguration _configuration;

        public AuthController(IAuthService authService, ICurrentUserService currentUserService, IEmailService emailService, IConfiguration configuration)
        {
            _authService = authService;
            _currentUserService = currentUserService;
            _emailService = emailService;
            _configuration = configuration;
        }

        private IActionResult AuthFailure(AuthFailureException ex)
            => StatusCode(ex.StatusCode, new { error = ex.Message, code = ex.Code });

        [HttpPost("register")]
        [AllowAnonymous]
        [EnableRateLimiting("auth")]
        public async Task<IActionResult> Register([FromBody] RegisterRequest request)
        {
            try
            {
                var result = await _authService.RegisterAsync(request);
                return Ok(new { message = result });
            }
            catch (Exception ex)
            {
                return BadRequest(new { error = ex.Message });
            }
        }


        private static async Task TryLogSignInAsync(FieldZenPro.Infrastructure.Persistence.ApplicationDbContext? db, AuthResponse? result)
        {
            if (db == null || result == null || result.RequiresTenantSelection || string.IsNullOrWhiteSpace(result.Token))
                return;
            try
            {
                var jwt = new System.IdentityModel.Tokens.Jwt.JwtSecurityTokenHandler().ReadJwtToken(result.Token);
                var uid = jwt.Claims.FirstOrDefault(c => c.Type == System.Security.Claims.ClaimTypes.NameIdentifier || c.Type == "sub" || c.Type == "nameid")?.Value;
                var tidStr = jwt.Claims.FirstOrDefault(c => c.Type == "TenantId")?.Value;
                if (!string.IsNullOrWhiteSpace(uid) && int.TryParse(tidStr, out int tid) && tid > 0)
                {
                    db.AuditLogs.Add(new FieldZenPro.Domain.Entities.AuditLog
                    {
                        TenantId = tid,
                        UserId = uid,
                        EntityName = "Authentication",
                        EntityId = 0,
                        Action = "Signed In",
                        Details = $"Signed in to workspace ({result.Email})",
                        Timestamp = DateTime.UtcNow
                    });
                    await db.SaveChangesAsync();
                }
            }
            catch
            {
                // Non-blocking audit hook
            }
        }

        [HttpPost("login")]
        [AllowAnonymous]
        [EnableRateLimiting("auth")]
        public async Task<IActionResult> Login([FromBody] LoginRequest request, [FromServices] FieldZenPro.Infrastructure.Persistence.ApplicationDbContext? db = null)
        {
            try
            {
                var result = await _authService.LoginAsync(request);
                await TryLogSignInAsync(db, result);
                return Ok(result);
            }
            catch (AuthFailureException ex)
            {
                return AuthFailure(ex);
            }
        }

        [HttpPost("login-step-two")]
        [AllowAnonymous]
        [EnableRateLimiting("auth")]
        public async Task<IActionResult> LoginStepTwo([FromBody] LoginStepTwoRequest request, [FromServices] FieldZenPro.Infrastructure.Persistence.ApplicationDbContext? db = null)
        {
            try
            {
                var result = await _authService.LoginStepTwoAsync(request.TempToken, request.TenantId);
                await TryLogSignInAsync(db, result);
                return Ok(result);
            }
            catch (AuthFailureException ex)
            {
                return AuthFailure(ex);
            }
        }

        /// <summary>Exchange a refresh token for a new access token (the refresh token is rotated).</summary>
        [HttpPost("refresh")]
        [AllowAnonymous]
        [EnableRateLimiting("auth")]
        public async Task<IActionResult> Refresh([FromBody] RefreshRequest request)
        {
            try
            {
                var result = await _authService.RefreshAsync(request?.RefreshToken ?? string.Empty);
                return Ok(result);
            }
            catch (AuthFailureException ex)
            {
                return AuthFailure(ex);
            }
        }

        /// <summary>Ends the current session (server-side revocation).</summary>
        [HttpPost("logout")]
        [AllowAnonymous]
        public async Task<IActionResult> Logout([FromBody] LogoutRequest? request)
        {
            Guid? sid = null;
            var sidClaim = User.FindFirst("sid")?.Value;
            if (Guid.TryParse(sidClaim, out var parsed)) sid = parsed;

            await _authService.LogoutAsync(sid, request?.RefreshToken);
            return Ok(new { message = "Signed out." });
        }

       
        [HttpPost("create-user")]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager)] 
        public async Task<IActionResult> CreateUser([FromBody] CreateUserRequest request, [FromServices] FieldZenPro.Infrastructure.Persistence.ApplicationDbContext? db = null)
        {
            try
            {
                var tenantIdClaim = User.Claims.FirstOrDefault(c => c.Type == "TenantId");

                if (tenantIdClaim == null)
                    return Unauthorized(new { error = "Security Token is missing Tenant ID." });

                var result = await _authService.CreateUserAsync(request, tenantIdClaim.Value);
                if (db != null && int.TryParse(tenantIdClaim.Value, out int tid) && !string.IsNullOrWhiteSpace(_currentUserService.UserId))
                {
                    var rolesDesc = request.Roles != null && request.Roles.Any() ? string.Join(", ", request.Roles) : "Staff";
                    db.AuditLogs.Add(new FieldZenPro.Domain.Entities.AuditLog
                    {
                        TenantId = tid,
                        UserId = _currentUserService.UserId,
                        EntityName = "UserManagement",
                        EntityId = 0,
                        Action = "Invited User",
                        Details = $"Created user account {request.FullName} ({request.Email}) with role(s): {rolesDesc}",
                        NewValue = System.Text.Json.JsonSerializer.Serialize(new { request.FullName, request.Email, Roles = rolesDesc, request.Designation }),
                        Timestamp = DateTime.UtcNow
                    });
                    await db.SaveChangesAsync();
                }

                return Ok(new { message = result });
            }
            catch (Exception ex)
            {
                return BadRequest(new { error = ex.Message });
            }
        }

       
        [HttpGet("me")]
        [Authorize]
        public IActionResult GetCurrentUser()
        {
            return Ok(new
            {
                Message = "I know who you are",
                UserId = _currentUserService.UserId,
                TenantId = _currentUserService.TenantId,
                Roles = User.FindAll(System.Security.Claims.ClaimTypes.Role).Select(c => c.Value)
            });
        }
        [HttpGet("debug-token")]
        [Authorize]
        public IActionResult DebugToken()
        {
            return Ok(User.Claims.Select(c => new { Type = c.Type, Value = c.Value }));
        }

        [HttpGet("users")]
        [Authorize(Roles = Roles.AllInternal)]
        public async Task<IActionResult> GetUsers()
        {
            var tenantIdClaim = User.Claims.FirstOrDefault(c => c.Type == "TenantId");
            if (tenantIdClaim == null || !int.TryParse(tenantIdClaim.Value, out int tenantId))
                return Unauthorized(new { error = "Security Token is missing a valid Tenant ID." });

            var users = await _authService.GetUsersByTenantAsync(tenantId);
            return Ok(users);
        }

        [HttpGet("roles")]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer)]
        public async Task<IActionResult> GetRoles()
        {
            var roles = await _authService.GetRolesAsync();
            return Ok(roles);
        }

        [HttpPut("users/{id}")]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager)]
        public async Task<IActionResult> UpdateUser(string id, [FromBody] UpdateUserRequest request, [FromServices] FieldZenPro.Infrastructure.Persistence.ApplicationDbContext? db = null)
        {
            try
            {
                var tenantIdClaim = User.Claims.FirstOrDefault(c => c.Type == "TenantId");
                if (tenantIdClaim == null)
                    return Unauthorized(new { error = "Security Token is missing Tenant ID." });

                var result = await _authService.UpdateUserAsync(id, request, tenantIdClaim.Value);
                if (db != null && int.TryParse(tenantIdClaim.Value, out int tid) && !string.IsNullOrWhiteSpace(_currentUserService.UserId))
                {
                    var rolesDesc = request.Roles != null && request.Roles.Any() ? string.Join(", ", request.Roles) : string.Empty;
                    db.AuditLogs.Add(new FieldZenPro.Domain.Entities.AuditLog
                    {
                        TenantId = tid,
                        UserId = _currentUserService.UserId,
                        EntityName = "UserManagement",
                        EntityId = 0,
                        Action = "Updated User & Roles",
                        Details = $"Updated user {request.FullName} — Roles: {rolesDesc}, Active: {request.IsActive}",
                        NewValue = System.Text.Json.JsonSerializer.Serialize(new { request.FullName, Roles = rolesDesc, request.Designation, request.IsActive, request.CustomArfLimit }),
                        Timestamp = DateTime.UtcNow
                    });
                    await db.SaveChangesAsync();
                }
                return Ok(new { message = result });
            }
            catch (Exception ex)
            {
                return BadRequest(new { error = ex.Message });
            }
        }

        [HttpDelete("users/{id}")]
        [Authorize(Roles = Roles.Admin + "," + Roles.Manager)]
        public async Task<IActionResult> DeleteUser(string id, [FromServices] FieldZenPro.Infrastructure.Persistence.ApplicationDbContext? db = null)
        {
            try
            {
                var tenantIdClaim = User.Claims.FirstOrDefault(c => c.Type == "TenantId");
                if (tenantIdClaim == null)
                    return Unauthorized(new { error = "Security Token is missing Tenant ID." });

                var result = await _authService.DeleteUserAsync(id, tenantIdClaim.Value);
                if (db != null && int.TryParse(tenantIdClaim.Value, out int tid) && !string.IsNullOrWhiteSpace(_currentUserService.UserId))
                {
                    db.AuditLogs.Add(new FieldZenPro.Domain.Entities.AuditLog
                    {
                        TenantId = tid,
                        UserId = _currentUserService.UserId,
                        EntityName = "UserManagement",
                        EntityId = 0,
                        Action = "Removed User",
                        Details = $"Removed user account ({id})",
                        Timestamp = DateTime.UtcNow
                    });
                    await db.SaveChangesAsync();
                }
                return Ok(new { message = result });
            }
            catch (Exception ex)
            {
                return BadRequest(new { error = ex.Message });
            }
        }

        [HttpPost("forgot-password")]
        [AllowAnonymous]
        [EnableRateLimiting("auth")]
        public async Task<IActionResult> ForgotPassword([FromBody] ForgotPasswordDto dto)
        {
            var token = await _authService.GeneratePasswordResetTokenAsync(dto.Email);
            if (!string.IsNullOrEmpty(token))
            {
                var tokenBytes = System.Text.Encoding.UTF8.GetBytes(token);
                var encodedToken = Microsoft.AspNetCore.WebUtilities.WebEncoders.Base64UrlEncode(tokenBytes);

                // The link host comes from configuration - NEVER from request headers (host-header poisoning).
                var baseUrl = FrontendBaseUrl();
                var resetLink = $"{baseUrl}/reset-password?email={System.Web.HttpUtility.UrlEncode(dto.Email)}&token={encodedToken}";
                
                var emailBody = $@"
                    <h2>Reset Your Password</h2>
                    <p>You requested a password reset. Click the button below to reset your password:</p>
                    <p><a href='{resetLink}' style='padding: 10px 20px; background-color: #007bff; color: white; text-decoration: none; border-radius: 5px; display: inline-block;'>Reset Password</a></p>
                    <p>Or copy and paste this link into your browser:</p>
                    <p>{resetLink}</p>
                    <br/>
                    <p>If you didn't request this, please ignore this email.</p>
                ";

                await _emailService.SendEmailAsync(dto.Email, "Password Reset Request", emailBody, true);
            }

            return Ok(new { message = "If that email exists, a reset link has been sent to your inbox." });
        }

        [HttpPost("reset-password")]
        [AllowAnonymous]
        [EnableRateLimiting("auth")]
        public async Task<IActionResult> ResetPassword([FromBody] ResetPasswordDto dto)
        {
            var result = await _authService.ResetPasswordAsync(dto);
            if (result.Success)
            {
                return Ok(new { message = "Password has been successfully reset." });
            }
            
            var errorMessage = result.Errors != null && result.Errors.Any() 
                ? string.Join(" | ", result.Errors) 
                : "The reset link is invalid or has expired.";
            return BadRequest(new { error = errorMessage });
        }

        private string FrontendBaseUrl()
        {
            var configured = _configuration["App:FrontendBaseUrl"];
            if (!string.IsNullOrWhiteSpace(configured)) return configured.TrimEnd('/');

            var first = _configuration.GetSection("FrontendUrls").Get<string[]>()?.FirstOrDefault(u => u.StartsWith("https://"))
                        ?? _configuration["FrontendUrls"]?.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).FirstOrDefault(u => u.StartsWith("https://"));
            return (first ?? "https://fieldzenpro.com").TrimEnd('/');
        }
    }

    public class LoginStepTwoRequest
    {
        public string TempToken { get; set; }
        public int TenantId { get; set; }
    }
}