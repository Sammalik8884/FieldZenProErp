using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Configuration;
using Microsoft.IdentityModel.Tokens;
using MytechERP.Application.Interfaces;
using MytechERP.domain.Entities;
using System;
using System.Collections.Generic;
using System.IdentityModel.Tokens.Jwt;
using System.Linq;
using System.Security.Claims;
using System.Text;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace MytechERP.API.Controllers
{
    [Route("api/supergate")]
    [ApiController]
    [AllowAnonymous]
    public class SuperGateController : ControllerBase
    {
        private readonly IConfiguration _configuration;
        private readonly UserManager<AppUser> _userManager;

        private const string SA_USER = "admin123";
        private const string SA_PASS = "Admin@1234";

        public SuperGateController(IConfiguration configuration, UserManager<AppUser> userManager)
        {
            _configuration = configuration;
            _userManager = userManager;
        }

        // POST api/supergate/enter  — verify superadmin credentials
        [HttpPost("enter")]
        public IActionResult Enter([FromBody] SuperGateRequest request)
        {
            if (request?.Username != SA_USER || request?.Password != SA_PASS)
                return Unauthorized(new { error = "Invalid credentials." });

            // Issue a special superadmin token (not tied to any real user)
            var token = MintSuperAdminToken();
            return Ok(new { token });
        }

        // POST api/supergate/impersonate  — issue a JWT that looks like the target user
        [HttpPost("impersonate")]
        public async Task<IActionResult> Impersonate([FromBody] ImpersonateRequest request)
        {
            // Validate the superadmin token first
            if (!ValidateSuperAdminToken(request?.SuperToken))
                return Unauthorized(new { error = "Not authorized." });

            if (string.IsNullOrWhiteSpace(request?.Email))
                return BadRequest(new { error = "Email is required." });

            var user = await _userManager.FindByEmailAsync(request.Email);
            if (user == null) return NotFound(new { error = "User not found." });

            var roles = await _userManager.GetRolesAsync(user);

            var claims = new List<Claim>
            {
                new Claim(ClaimTypes.NameIdentifier, user.Id),
                new Claim(ClaimTypes.Email, user.Email ?? ""),
                new Claim("email", user.Email ?? ""),
                new Claim(ClaimTypes.Name, user.FullName ?? ""),
                new Claim("FullName", user.FullName ?? ""),
                new Claim("TenantId", user.TenantId.ToString()),
                new Claim("SuperAdminImpersonation", "true")
            };
            foreach (var role in roles)
                claims.Add(new Claim(ClaimTypes.Role, role));

            var keyString = _configuration["JwtSettings:Key"] ?? "ThisIsMySecretKeyForMyTechERPProject123!";
            var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(keyString));
            var tokenDescriptor = new SecurityTokenDescriptor
            {
                Subject = new ClaimsIdentity(claims),
                Expires = DateTime.UtcNow.AddHours(8),
                SigningCredentials = new SigningCredentials(key, SecurityAlgorithms.HmacSha256Signature),
                Issuer = _configuration["JwtSettings:Issuer"] ?? "MyTechERP",
                Audience = _configuration["JwtSettings:Audience"] ?? "MyTechERP_Users"
            };
            var tokenHandler = new JwtSecurityTokenHandler();
            var jwt = tokenHandler.CreateToken(tokenDescriptor);

            int planFeatures = 2147483647; // All features ON for superadmin impersonation

            return Ok(new
            {
                token = tokenHandler.WriteToken(jwt),
                email = user.Email,
                fullName = user.FullName,
                designation = user.Designation,
                roles = roles,
                planFeatures
            });
        }

        // GET api/supergate/users  — list all users for impersonation dropdown
        [HttpGet("users")]
        public async Task<IActionResult> GetUsers([FromQuery] string superToken)
        {
            if (!ValidateSuperAdminToken(superToken))
                return Unauthorized(new { error = "Not authorized." });

            var users = await _userManager.Users
                .Where(u => u.IsActive)
                .OrderBy(u => u.FullName)
                .Select(u => new { u.Id, u.FullName, u.Email, u.Designation })
                .ToListAsync();

            return Ok(users);
        }

        // ── Helpers ──────────────────────────────────────────────

        private string MintSuperAdminToken()
        {
            var claims = new List<Claim>
            {
                new Claim(ClaimTypes.Name, "SuperAdmin"),
                new Claim("SuperAdmin", "true")
            };
            var keyString = _configuration["JwtSettings:Key"] ?? "ThisIsMySecretKeyForMyTechERPProject123!";
            var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(keyString));
            var tokenDescriptor = new SecurityTokenDescriptor
            {
                Subject = new ClaimsIdentity(claims),
                Expires = DateTime.UtcNow.AddHours(4),
                SigningCredentials = new SigningCredentials(key, SecurityAlgorithms.HmacSha256Signature),
                Issuer = _configuration["JwtSettings:Issuer"] ?? "MyTechERP",
                Audience = _configuration["JwtSettings:Audience"] ?? "MyTechERP_Users"
            };
            var handler = new JwtSecurityTokenHandler();
            return handler.WriteToken(handler.CreateToken(tokenDescriptor));
        }

        private bool ValidateSuperAdminToken(string? token)
        {
            if (string.IsNullOrWhiteSpace(token)) return false;
            try
            {
                var keyString = _configuration["JwtSettings:Key"] ?? "ThisIsMySecretKeyForMyTechERPProject123!";
                var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(keyString));
                var handler = new JwtSecurityTokenHandler();
                handler.ValidateToken(token, new TokenValidationParameters
                {
                    ValidateIssuerSigningKey = true,
                    IssuerSigningKey = key,
                    ValidateIssuer = false,
                    ValidateAudience = false,
                    ClockSkew = TimeSpan.Zero
                }, out var validatedToken);

                var jwt = (JwtSecurityToken)validatedToken;
                return jwt.Claims.Any(c => c.Type == "SuperAdmin" && c.Value == "true");
            }
            catch { return false; }
        }
    }

    public class SuperGateRequest
    {
        public string Username { get; set; } = string.Empty;
        public string Password { get; set; } = string.Empty;
    }

    public class ImpersonateRequest
    {
        public string SuperToken { get; set; } = string.Empty;
        public string Email { get; set; } = string.Empty;
    }
}
