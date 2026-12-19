using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using FieldZenPro.Application.Common;
using FieldZenPro.Application.DTOs;
using FieldZenPro.Application.DTOs.CRM;
using FieldZenPro.Application.Exceptions;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Entities;
using FieldZenPro.Infrastructure.Persistence;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Claims;
using System.Threading.Tasks;

namespace FieldZenPro.Infrastructure.Services
{
    public class AuthService : IAuthService
    {
        private readonly UserManager<AppUser> _userManager;
        private readonly RoleManager<IdentityRole> _roleManager;
        private readonly ApplicationDbContext _context;
        private readonly IConfiguration _configuration;
        private readonly ISubscriptionService _subscriptionService;
        private readonly ITokenService _tokens;
        private readonly ISessionService _sessions;
        private readonly IHttpContextAccessor _http;
        private readonly ILogger<AuthService> _logger;
        private readonly ITenantBrandingService _branding;
        private readonly ITenantPermissionService _permissions;

        public AuthService(
             UserManager<AppUser> userManager,
             RoleManager<IdentityRole> roleManager,
             ApplicationDbContext context,
             IConfiguration configuration,
             ISubscriptionService subscriptionService,
             ITokenService tokens,
             ISessionService sessions,
             IHttpContextAccessor http,
             ILogger<AuthService> logger,
             ITenantBrandingService branding,
             ITenantPermissionService permissions)
        {
            _userManager = userManager;
            _roleManager = roleManager;
            _context = context;
            _configuration = configuration;
            _subscriptionService = subscriptionService;
            _tokens = tokens;
            _sessions = sessions;
            _http = http;
            _logger = logger;
            _branding = branding;
            _permissions = permissions;
        }


        public async Task<string> RegisterAsync(RegisterRequest request)
        {
            var regProfile = CountryProfileHelper.Get(request.CountryCode);
            var newTenant = new Tenant
            {
                CompanyName = request.CompanyName,
                CountryCode = regProfile.Code,
                BillingCurrency = regProfile.DefaultCurrency,
                MonthlyFeePkr = regProfile.DefaultMonthlyFee,
                SubscriptionPlan = "Trial",
                CreatedAt = DateTime.UtcNow,
                TrialStartedAt = DateTime.UtcNow,
                SubscriptionExpiresAt = DateTime.UtcNow.AddDays(14),
                IsActive = true
            };
            _context.Tenants.Add(newTenant);
            await _context.SaveChangesAsync();
            await _context.Entry(newTenant).ReloadAsync();

            if (newTenant.Id == 0) throw new Exception("DB failed to generate ID");

            await _branding.EnsureDefaultSettingsAsync(newTenant.Id, request.CompanyName, regProfile.Code);

            var user = new AppUser
            {
                UserName = $"{request.Email}_{newTenant.Id}",
                Email = request.Email,
                FullName = request.FullName,
                TenantId = newTenant.Id,
                IsActive = true
            };

            var result = await _userManager.CreateAsync(user, request.Password);

            if (result.Succeeded)
            {

                await EnsureRolesExist();
                await _userManager.AddToRoleAsync(user, "CEO");

                return "Company registered successfully! You are the CEO.";
            }
            else
            {
                var errors = string.Join(",", result.Errors.Select(e => e.Description));
                throw new Exception(errors);
            }
        }

        /// <summary>
        /// A company may have at most Tenant.MaxUsers ACTIVE users (the plan limit is also honoured). Deactivated users do not use a seat.
        /// </summary>
        private async Task EnsureSeatAvailableAsync(int tenantId)
        {
            var activeCount = await _userManager.Users.CountAsync(u => u.TenantId == tenantId && u.IsActive);

            var tenantMax = await _context.Tenants.AsNoTracking().Where(t => t.Id == tenantId).Select(t => t.MaxUsers).FirstOrDefaultAsync();
            var planMax = await _context.TenantSubscriptions.AsNoTracking()
                .Where(s => s.TenantId == tenantId && s.SubscriptionStatus == FieldZenPro.Domain.Enums.SubscriptionStatus.Active)
                .Select(s => (int?)s.Plan.MaxUsers).FirstOrDefaultAsync();

            var maxUsers = tenantMax > 0 ? tenantMax : (planMax ?? 25);
            if (activeCount >= maxUsers)
                throw new InvalidOperationException($"User seat limit ({maxUsers}) reached for this company. Please contact support to add more seats.");
        }
        public async Task<string> CreateUserAsync(CreateUserRequest request, string currentAdminTenantId)
        {
            int tenantId = int.Parse(currentAdminTenantId);

            await EnsureSeatAvailableAsync(tenantId);


            if (request.Roles != null && request.Roles.Contains("Customer"))
            {
                var customerRecord = await _context.Customers
                    .FirstOrDefaultAsync(c => c.Email.ToLower() == request.Email.ToLower() && c.TenantId == tenantId);

                if (customerRecord == null)
                    throw new Exception(
                        $"No CRM customer found with email '{request.Email}'. " +
                        "Please add the customer in the Customers module first, then create their portal account.");
            }

            var newUser = new AppUser
            {
                UserName = $"{request.Email}_{tenantId}",
                Email = request.Email,
                FullName = request.FullName,
                Designation = request.Designation ?? string.Empty,
                TenantId = tenantId,
                IsActive = true,
                SiteId = request.SiteId,
                Region = request.Region,
                CustomArfLimit = request.CustomArfLimit
            };

            var result = await _userManager.CreateAsync(newUser, request.Password);

            if (!result.Succeeded)
            {
                throw new Exception(string.Join(",", result.Errors.Select(e => e.Description)));
            }

            await EnsureRolesExist();
            var validRoles = new List<string>();
            if (request.Roles != null && request.Roles.Any())
            {
                foreach (var role in request.Roles)
                {
                    if (await _roleManager.RoleExistsAsync(role))
                    {
                        validRoles.Add(role);
                    }
                }
            }
            if (!validRoles.Any())
            {
                validRoles.Add("Technician");
            }
            await _userManager.AddToRolesAsync(newUser, validRoles);

            return $"User created successfully with roles: {string.Join(", ", validRoles)}";
        }


        // ───────────────────────── LOGIN ─────────────────────────

        /// <summary>
        /// Step 1. Checks the password against EVERY account that shares this email (one per company).
        /// Only accounts whose own password matches, that are active, whose company is active and that are not
        /// locked out are eligible. One eligible account logs in directly; several require a company choice.
        /// </summary>
        public async Task<AuthResponse> LoginAsync(LoginRequest request)
        {
            var email = (request.Email ?? string.Empty).Trim();
            if (email.Length == 0 || string.IsNullOrEmpty(request.Password))
                throw AuthFailureException.InvalidCredentials();

            var candidates = await _context.Users.Where(u => u.Email == email).ToListAsync();
            if (candidates.Count == 0)
            {
                // Spend comparable time so response timing doesn't reveal whether the email exists.
                _ = _userManager.PasswordHasher.HashPassword(new AppUser(), request.Password);
                throw AuthFailureException.InvalidCredentials();
            }

            var matched = new List<AppUser>();
            bool anyLockedOut = false;
            foreach (var candidate in candidates)
            {
                if (await _userManager.IsLockedOutAsync(candidate)) { anyLockedOut = true; continue; }
                if (await _userManager.CheckPasswordAsync(candidate, request.Password)) matched.Add(candidate);
            }

            if (matched.Count == 0)
            {
                // Count the failure only when NO account accepted the password, so signing in to one
                // company never penalises the person's account in another company.
                foreach (var candidate in candidates)
                {
                    if (await _userManager.GetLockoutEnabledAsync(candidate))
                        await _userManager.AccessFailedAsync(candidate);
                }
                if (anyLockedOut)
                    throw new AuthFailureException("account_locked", "Too many failed attempts. Try again in 15 minutes.", 429);
                throw AuthFailureException.InvalidCredentials();
            }

            foreach (var user in matched) await _userManager.ResetAccessFailedCountAsync(user);

            // From here the password is proven, so it is safe to explain WHY a login is refused.
            var tenantIds = matched.Select(u => u.TenantId).Distinct().ToList();
            var tenants = await _context.Tenants.AsNoTracking()
                .Where(t => tenantIds.Contains(t.Id))
                .ToDictionaryAsync(t => t.Id);

            var eligible = new List<AppUser>();
            bool sawInactiveUser = false, sawSuspendedCompany = false;
            foreach (var user in matched.GroupBy(u => u.TenantId).Select(g => g.First()))
            {
                if (!user.IsActive) { sawInactiveUser = true; continue; }
                if (user.TenantId != 0 && (!tenants.TryGetValue(user.TenantId, out var tenant) || !tenant.IsActive || tenant.DeletedAt != null))
                { sawSuspendedCompany = true; continue; }
                eligible.Add(user);
            }

            if (eligible.Count == 0)
            {
                if (sawSuspendedCompany)
                    throw new AuthFailureException("company_suspended", "This company account is suspended. Please contact support.", 403);
                if (sawInactiveUser)
                    throw new AuthFailureException("account_inactive", "Your account has been deactivated. Please contact your administrator.", 403);
                throw AuthFailureException.InvalidCredentials();
            }

            if (eligible.Count > 1)
            {
                var eligibleTenantIds = eligible.Select(u => u.TenantId).ToList();
                return new AuthResponse
                {
                    RequiresTenantSelection = true,
                    TempToken = _tokens.CreateTempToken(email, eligibleTenantIds),
                    Tenants = eligible.Select(u => new TenantInfo
                    {
                        TenantId = u.TenantId,
                        CompanyName = tenants.TryGetValue(u.TenantId, out var t) ? t.CompanyName : "Unknown Workspace",
                        UserId = u.Id
                    }).ToList()
                };
            }

            return await CreateSessionAndResponse(eligible[0]);
        }

        /// <summary>Step 2 (only when the email belongs to several companies): pick one of the companies whose password already matched.</summary>
        public async Task<AuthResponse> LoginStepTwoAsync(string tempToken, int tenantId)
        {
            string email;
            IReadOnlyList<int> allowed;
            try
            {
                (email, allowed) = _tokens.ReadTempToken(tempToken);
            }
            catch (Exception ex)
            {
                _logger.LogInformation("Tenant selection token rejected: {Type}", ex.GetType().Name);
                throw new AuthFailureException("selection_expired", "Your sign-in session expired. Please sign in again.");
            }

            if (!allowed.Contains(tenantId))
                throw new AuthFailureException("invalid_selection", "Invalid company selection. Please sign in again.");

            var user = await _context.Users.FirstOrDefaultAsync(u => u.Email == email && u.TenantId == tenantId);
            if (user == null) throw new AuthFailureException("invalid_selection", "Invalid company selection. Please sign in again.");

            await EnsureCanSignInAsync(user);
            return await CreateSessionAndResponse(user);
        }

        /// <summary>Exchanges a refresh token for a new access token + a new (rotated) refresh token.</summary>
        public async Task<AuthResponse> RefreshAsync(string refreshToken)
        {
            var ip = ClientIp();
            var ua = _http.HttpContext?.Request.Headers["User-Agent"].ToString();

            var rotated = await _sessions.RotateAsync(refreshToken, ip, ua);
            if (!rotated.Success)
            {
                var status = rotated.Error == "concurrent_refresh" ? 409 : 401;
                throw new AuthFailureException(rotated.Error ?? "invalid_refresh_token", "Please sign in again.", status);
            }

            var user = await _context.Users.FirstOrDefaultAsync(u => u.Id == rotated.UserId);
            if (user == null)
            {
                await _sessions.RevokeAsync(rotated.SessionId, "user_missing");
                throw new AuthFailureException("invalid_refresh_token", "Please sign in again.");
            }

            try { await EnsureCanSignInAsync(user); }
            catch
            {
                await _sessions.RevokeAsync(rotated.SessionId, "account_blocked");
                throw;
            }

            return await BuildAuthResponse(user, rotated.SessionId, rotated.RefreshToken);
        }

        public async Task LogoutAsync(Guid? sessionId, string? refreshToken)
        {
            if (sessionId.HasValue)
            {
                await _sessions.RevokeAsync(sessionId.Value, "logout");
                return;
            }

            if (!string.IsNullOrWhiteSpace(refreshToken))
            {
                var hash = _tokens.HashToken(refreshToken);
                var id = await _context.UserSessions.AsNoTracking()
                    .Where(s => s.RefreshTokenHash == hash)
                    .Select(s => (Guid?)s.Id).FirstOrDefaultAsync();
                if (id.HasValue) await _sessions.RevokeAsync(id.Value, "logout");
            }
        }

        private async Task EnsureCanSignInAsync(AppUser user)
        {
            if (await _userManager.IsLockedOutAsync(user))
                throw new AuthFailureException("account_locked", "Too many failed attempts. Try again in 15 minutes.", 429);
            if (!user.IsActive)
                throw new AuthFailureException("account_inactive", "Your account has been deactivated. Please contact your administrator.", 403);
            if (user.TenantId != 0)
            {
                var tenantState = await _context.Tenants.AsNoTracking()
                    .Where(t => t.Id == user.TenantId)
                    .Select(t => new { t.IsActive, t.DeletedAt })
                    .FirstOrDefaultAsync();
                if (tenantState == null || !tenantState.IsActive || tenantState.DeletedAt != null)
                    throw new AuthFailureException("company_suspended", "This company account is suspended. Please contact support.", 403);
            }
        }

        private async Task<AuthResponse> CreateSessionAndResponse(AppUser user)
        {
            var ua = _http.HttpContext?.Request.Headers["User-Agent"].ToString();
            var session = await _sessions.CreateAsync(user.Id, user.TenantId, ClientIp(), ua);
            return await BuildAuthResponse(user, session.SessionId, session.RefreshToken);
        }

        private async Task<AuthResponse> BuildAuthResponse(AppUser user, Guid sessionId, string refreshToken)
        {
            var authClaims = new List<Claim>
            {
                new Claim(ClaimTypes.NameIdentifier, user.Id ?? ""),
                new Claim(ClaimTypes.Email, user.Email ?? ""),
                new Claim("TenantId", user.TenantId.ToString()),
                new Claim("FullName", user.FullName ?? ""),
                new Claim(ClaimTypes.Name, user.FullName ?? ""),
                new Claim("sid", sessionId.ToString())
            };

            var userRoles = await _userManager.GetRolesAsync(user);
            foreach (var role in userRoles)
            {
                authClaims.Add(new Claim(ClaimTypes.Role, role));
            }

            var token = _tokens.CreateAccessToken(authClaims);

            int planFeaturesVal = 0;
            string companyName = string.Empty;
            var capabilities = new List<string>();
            if (user.TenantId > 0)
            {
                var planFeatures = await _subscriptionService.GetPlanFeaturesAsync(user.TenantId);
                planFeaturesVal = (int)planFeatures;
                var settings = await _branding.GetForTenantAsync(user.TenantId);
                companyName = settings.DisplayName;
                var capSet = await _permissions.GetCapabilitiesForUserAsync(user.TenantId, user.Id, userRoles);
                capabilities = capSet.OrderBy(c => c).ToList();
            }

            return new AuthResponse
            {
                Token = token,
                RefreshToken = refreshToken,
                ExpiresInSeconds = (int)_tokens.AccessTokenLifetime.TotalSeconds,
                Email = user.Email,
                Capabilities = capabilities,
                CompanyName = companyName,
                FullName = user.FullName,
                Designation = user.Designation,
                Roles = userRoles.ToList(),
                PlanFeatures = planFeaturesVal
            };
        }

        private string? ClientIp() => _http.HttpContext?.Connection.RemoteIpAddress?.ToString();

        public async Task<string> GeneratePasswordResetTokenAsync(string email)
        {
            var user = await _context.Users.FirstOrDefaultAsync(u => u.Email == email);
            if (user == null) return string.Empty;
            return await _userManager.GeneratePasswordResetTokenAsync(user);
        }

        public async Task<(bool Success, string[] Errors)> ResetPasswordAsync(ResetPasswordDto dto)
        {
            // Reset for ALL accounts sharing this email (multi-tenant)
            var users = await _context.Users.Where(u => u.Email == dto.Email).ToListAsync();
            if (!users.Any()) return (false, new[] { "User not found." });

            string decodedToken = dto.Token;
            try
            {
                var decodedTokenBytes = Microsoft.AspNetCore.WebUtilities.WebEncoders.Base64UrlDecode(dto.Token);
                decodedToken = System.Text.Encoding.UTF8.GetString(decodedTokenBytes);
            }
            catch (Exception)
            {
                return (false, new[] { "The reset link is invalid or has expired." });
            }

            bool anySuccess = false;
            var errors = new List<string>();
            foreach (var user in users)
            {
                var result = await _userManager.ResetPasswordAsync(user, decodedToken, dto.NewPassword);
                if (result.Succeeded)
                {
                    anySuccess = true;
                    // A password reset must end every existing login of that account.
                    await _sessions.RevokeAllForUserAsync(user.Id, "password_reset");
                }
                else
                {
                    errors.AddRange(result.Errors.Select(e => e.Description));
                }
            }
            return (anySuccess, errors.Distinct().ToArray());
        }

        private async Task EnsureRolesExist()
        {
            string[] roleNames = { "CEO", "Project Director", "Engineer", "Technician", "Customer", "Estimation", "Salesman", "Accounts Head", "Software Developer", "Procurement Head", "Procurement Executive", "Site Supervisor", "Temporary Employee", "Permanent Employee", "Accounts Assistant", "Document Controller", "Regional Head" };

            foreach (var roleName in roleNames)
            {
                if (!await _roleManager.RoleExistsAsync(roleName))
                {
                    await _roleManager.CreateAsync(new IdentityRole(roleName));
                }
            }
        }

        public async Task<IEnumerable<object>> GetUsersByTenantAsync(int tenantId)
        {
            var users = await _userManager.Users
                .Where(u => u.TenantId == tenantId)
                .ToListAsync();

            var result = new List<object>();
            foreach (var user in users)
            {
                var roles = await _userManager.GetRolesAsync(user);
                result.Add(new
                {
                    user.Id,
                    user.FullName,
                    user.Email,
                    user.Designation,
                    Roles = roles,
                    user.IsActive,
                    CustomArfLimit = user.CustomArfLimit
                });
            }

            return result;
        }

        public async Task<IEnumerable<string>> GetRolesAsync()
        {
            await EnsureRolesExist();
            var roles = await _roleManager.Roles.Select(r => r.Name).ToListAsync();
            return roles;
        }

        public async Task<string> UpdateUserAsync(string userId, UpdateUserRequest request, string tenantId)
        {
            var user = await _userManager.FindByIdAsync(userId);
            if (user == null)
                throw new Exception("User not found.");

            if (user.TenantId.ToString() != tenantId)
                throw new Exception("You do not have permission to update this user.");

            var wasActive = user.IsActive;
            if (!wasActive && request.IsActive) await EnsureSeatAvailableAsync(user.TenantId);

            user.FullName = string.IsNullOrWhiteSpace(request.FullName) ? user.FullName : request.FullName;
            user.Designation = request.Designation ?? string.Empty;
            user.SiteId = request.SiteId;
            user.Region = request.Region;
            user.IsActive = request.IsActive;
            user.CustomArfLimit = request.CustomArfLimit;

            var updateResult = await _userManager.UpdateAsync(user);
            if (!updateResult.Succeeded)
            {
                var errors = string.Join(", ", updateResult.Errors.Select(e => e.Description));
                throw new Exception($"Failed to update user details: {errors}");
            }

            // Deactivating a user signs them out everywhere immediately.
            if (wasActive && !user.IsActive)
                await _sessions.RevokeAllForUserAsync(user.Id, "user_deactivated");

            if (request.Roles != null)
            {
                var currentRoles = await _userManager.GetRolesAsync(user);

                var removeResult = await _userManager.RemoveFromRolesAsync(user, currentRoles);
                if (!removeResult.Succeeded)
                    throw new Exception("Failed to remove existing roles.");

                var addResult = await _userManager.AddToRolesAsync(user, request.Roles);
                if (!addResult.Succeeded)
                {
                    var errors = string.Join(", ", addResult.Errors.Select(e => e.Description));
                    throw new Exception($"Failed to assign new roles: {errors}");
                }
            }

            return "User updated successfully";
        }

        public async Task<string> DeleteUserAsync(string userId, string tenantId)
        {
            var user = await _userManager.FindByIdAsync(userId);
            if (user == null)
                throw new Exception("User not found.");

            if (user.TenantId.ToString() != tenantId)
                throw new Exception("You do not have permission to delete this user.");

            var currentRoles = await _userManager.GetRolesAsync(user);
            if (currentRoles.Contains(FieldZenPro.Domain.Roles.Roles.Admin))
            {
                throw new Exception("Cannot delete a CEO user.");
            }

            await _sessions.RevokeAllForUserAsync(user.Id, "user_deleted");

            var deleteResult = await _userManager.DeleteAsync(user);
            if (!deleteResult.Succeeded)
            {
                var errors = string.Join(", ", deleteResult.Errors.Select(e => e.Description));
                throw new Exception($"Failed to delete user: {errors}");
            }

            return "User deleted successfully";
        }
    }
}
