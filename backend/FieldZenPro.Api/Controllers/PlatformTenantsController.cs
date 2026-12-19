using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using FieldZenPro.Api.Middleware;
using FieldZenPro.Application.Common;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Entities;
using FieldZenPro.Domain.Entities.CRM;
using FieldZenPro.Domain.Entities.Platform;
using FieldZenPro.Domain.Entities.System;
using FieldZenPro.Infrastructure.Persistence;
using FieldZenPro.Infrastructure.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;

namespace FieldZenPro.Api.Controllers
{
    [Route("api/platform")]
    [ApiController]
    [Authorize(Policy = "PlatformOwner")]
    public class PlatformTenantsController : ControllerBase
    {
        private static readonly JsonSerializerOptions ExportJsonOptions = new()
        {
            WriteIndented = true,
            ReferenceHandler = ReferenceHandler.IgnoreCycles,
            DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull
        };

        private readonly ApplicationDbContext _db;
        private readonly UserManager<AppUser> _userManager;
        private readonly RoleManager<IdentityRole> _roleManager;
        private readonly ISessionService _sessions;
        private readonly ITokenService _tokens;
        private readonly ITenantBrandingService _branding;
        private readonly ITenantPermissionService _permissions;
        private readonly ISubscriptionService _subscriptions;
        private readonly ITenantPurgeService _purgeService;
        private readonly IMemoryCache _cache;
        private readonly IDataProtector _protector;

        public PlatformTenantsController(
            ApplicationDbContext db,
            UserManager<AppUser> userManager,
            RoleManager<IdentityRole> roleManager,
            ISessionService sessions,
            ITokenService tokens,
            ITenantBrandingService branding,
            ITenantPermissionService permissions,
            ISubscriptionService subscriptions,
            ITenantPurgeService purgeService,
            IMemoryCache cache,
            IDataProtectionProvider dataProtectionProvider)
        {
            _db = db;
            _userManager = userManager;
            _roleManager = roleManager;
            _sessions = sessions;
            _tokens = tokens;
            _branding = branding;
            _permissions = permissions;
            _subscriptions = subscriptions;
            _purgeService = purgeService;
            _cache = cache;
            _protector = dataProtectionProvider.CreateProtector(PlatformAuthController.TotpProtectorPurpose);
        }

        private string ActorEmail =>
            (User.FindFirstValue(ClaimTypes.Email) ?? User.FindFirstValue("email") ?? "unknown").Trim().ToLowerInvariant();

        private string? ClientIp() => HttpContext.Connection.RemoteIpAddress?.ToString();
        private string? UserAgent() => Request.Headers["User-Agent"].ToString();

        [HttpGet("overview")]
        public async Task<IActionResult> GetOverview()
        {
            var now = DateTime.UtcNow;
            var soon = now.AddDays(14);
            var monthStart = new DateTime(now.Year, now.Month, 1, 0, 0, 0, DateTimeKind.Utc);

            var tenants = await _db.Tenants.AsNoTracking().ToListAsync();
            var nonDeleted = tenants.Where(t => t.DeletedAt == null).ToList();

            var totalCompanies = nonDeleted.Count;
            var activeCompanies = nonDeleted.Count(t => t.IsActive);
            var trialCompanies = nonDeleted.Count(t =>
                t.IsActive &&
                (string.Equals(t.PlanTier, "Trial", StringComparison.OrdinalIgnoreCase) ||
                 string.Equals(t.SubscriptionPlan, "Trial", StringComparison.OrdinalIgnoreCase)));
            var suspendedCompanies = nonDeleted.Count(t => !t.IsActive);
            var deletedCompanies = tenants.Count(t => t.DeletedAt != null);
            var expiringSoonCompanies = nonDeleted.Count(t => t.IsActive && t.SubscriptionExpiresAt <= soon);

            var activeTenantIds = nonDeleted.Where(t => t.IsActive).Select(t => t.Id).ToHashSet();
            var totalActiveUsers = await _db.Users.AsNoTracking()
                .CountAsync(u => u.IsActive && u.TenantId > 0 && activeTenantIds.Contains(u.TenantId));

            static decimal MonthlyEquivalent(Tenant t) =>
                string.Equals(t.BillingCycle, "Yearly", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(t.BillingCycle, "Annual", StringComparison.OrdinalIgnoreCase)
                    ? Math.Round(t.MonthlyFeePkr / 12m, 2)
                    : t.MonthlyFeePkr;

            static string CurrencyOf(string? c) => string.IsNullOrWhiteSpace(c) ? "PKR" : c.Trim().ToUpperInvariant();

            var mrrByCurrency = nonDeleted
                .Where(t => t.IsActive)
                .GroupBy(t => CurrencyOf(t.BillingCurrency))
                .ToDictionary(g => g.Key, g => g.Sum(MonthlyEquivalent));
            var mrrPkr = mrrByCurrency.TryGetValue("PKR", out var mrrPkrValue) ? mrrPkrValue : 0m;

            var paidThisMonth = await _db.PlatformInvoices.AsNoTracking()
                .Where(i => i.Status == "Paid" && i.PaidAt != null && i.PaidAt >= monthStart)
                .Select(i => new { i.Currency, i.AmountPkr })
                .ToListAsync();
            var collectedThisMonthByCurrency = paidThisMonth
                .GroupBy(i => CurrencyOf(i.Currency))
                .ToDictionary(g => g.Key, g => g.Sum(i => i.AmountPkr));
            var collectedThisMonthPkr = collectedThisMonthByCurrency.TryGetValue("PKR", out var collectedPkrValue) ? collectedPkrValue : 0m;

            var overdueInvoicesCount = await _db.PlatformInvoices.AsNoTracking()
                .CountAsync(i => i.Status == "Pending" && i.DueDate < now);

            var recentAudit = await _db.PlatformAuditLogs.AsNoTracking()
                .OrderByDescending(a => a.CreatedAt)
                .Take(15)
                .Select(a => new
                {
                    id = a.Id,
                    actorEmail = a.ActorEmail,
                    action = a.Action,
                    tenantId = a.TargetTenantId,
                    targetTenantId = a.TargetTenantId,
                    companyName = a.TargetCompanyName,
                    targetCompanyName = a.TargetCompanyName,
                    details = a.DetailsJson,
                    detailsJson = a.DetailsJson,
                    ipAddress = a.IpAddress,
                    createdAt = a.CreatedAt
                })
                .ToListAsync();

            var expiringTenants = nonDeleted
                .Where(t => t.IsActive && t.SubscriptionExpiresAt <= soon)
                .OrderBy(t => t.SubscriptionExpiresAt)
                .Take(10)
                .Select(t => new
                {
                    id = t.Id,
                    companyName = t.CompanyName,
                    planTier = t.PlanTier,
                    monthlyFeePkr = t.MonthlyFeePkr,
                    monthlyFee = t.MonthlyFeePkr,
                    countryCode = t.CountryCode,
                    billingCurrency = t.BillingCurrency,
                    subscriptionExpiresAt = t.SubscriptionExpiresAt,
                    contactEmail = t.ContactEmail,
                    contactPhone = t.ContactPhone,
                    city = t.City
                })
                .ToList();

            return Ok(new
            {
                totalCompanies,
                activeCompanies,
                trialCompanies,
                suspendedCompanies,
                deletedCompanies,
                expiringSoonCompanies,
                totalActiveUsers,
                mrrPkr,
                collectedThisMonthPkr,
                mrrByCurrency,
                collectedThisMonthByCurrency,
                overdueInvoicesCount,
                recentAudit,
                expiringTenants
            });
        }

        [HttpGet("tenants")]
        public async Task<IActionResult> ListTenants(
            [FromQuery] string? search = null,
            [FromQuery] string? status = "all",
            [FromQuery] string? plan = null,
            [FromQuery] int page = 1,
            [FromQuery] int pageSize = 25)
        {
            if (page < 1) page = 1;
            if (pageSize < 1) pageSize = 25;
            if (pageSize > 200) pageSize = 200;

            var now = DateTime.UtcNow;
            var soon = now.AddDays(14);
            var query = _db.Tenants.AsNoTracking().AsQueryable();

            var normStatus = (status ?? "all").Trim().ToLowerInvariant();
            switch (normStatus)
            {
                case "active":
                    query = query.Where(t => t.IsActive && t.DeletedAt == null);
                    break;
                case "suspended":
                    query = query.Where(t => !t.IsActive && t.DeletedAt == null);
                    break;
                case "deleted":
                    query = query.Where(t => t.DeletedAt != null);
                    break;
                case "expiring":
                    query = query.Where(t => t.IsActive && t.DeletedAt == null && t.SubscriptionExpiresAt <= soon);
                    break;
            }

            if (!string.IsNullOrWhiteSpace(plan))
            {
                var p = plan.Trim();
                query = query.Where(t => t.PlanTier == p || t.SubscriptionPlan == p);
            }

            if (!string.IsNullOrWhiteSpace(search))
            {
                var s = search.Trim();
                query = query.Where(t =>
                    t.CompanyName.Contains(s) ||
                    t.Slug.Contains(s) ||
                    t.ContactEmail.Contains(s) ||
                    t.City.Contains(s) ||
                    t.NtnNumber.Contains(s));
            }

            var totalCount = await query.CountAsync();
            var pageTenants = await query
                .OrderByDescending(t => t.Id == 3)
                .ThenByDescending(t => t.CreatedAt)
                .Skip((page - 1) * pageSize)
                .Take(pageSize)
                .ToListAsync();

            var tenantIds = pageTenants.Select(t => t.Id).ToList();
            var userCounts = await _db.Users.AsNoTracking()
                .Where(u => tenantIds.Contains(u.TenantId))
                .GroupBy(u => u.TenantId)
                .Select(g => new
                {
                    TenantId = g.Key,
                    Total = g.Count(),
                    Active = g.Count(u => u.IsActive)
                })
                .ToDictionaryAsync(x => x.TenantId);

            var items = pageTenants.Select(t =>
            {
                userCounts.TryGetValue(t.Id, out var uc);
                return new
                {
                    id = t.Id,
                    companyName = t.CompanyName,
                    slug = t.Slug,
                    contactEmail = t.ContactEmail,
                    contactPhone = t.ContactPhone,
                    city = t.City,
                    ntnNumber = t.NtnNumber,
                    planTier = t.PlanTier,
                    monthlyFeePkr = t.MonthlyFeePkr,
                    monthlyFee = t.MonthlyFeePkr,
                    countryCode = t.CountryCode,
                    billingCurrency = t.BillingCurrency,
                    billingCycle = t.BillingCycle,
                    subscriptionExpiresAt = t.SubscriptionExpiresAt,
                    autoSuspendOnOverdue = t.AutoSuspendOnOverdue,
                    maxUsers = t.MaxUsers,
                    maxSessionsPerUser = t.MaxSessionsPerUser,
                    aiMonthlyQuota = t.AiMonthlyQuota,
                    enabledModules = ModuleAccessMiddleware.ParseModules(t.EnabledModulesJson),
                    isActive = t.IsActive,
                    status = ComputeStatus(t),
                    suspendedAt = t.SuspendedAt,
                    suspensionReason = t.SuspensionReason,
                    deletedAt = t.DeletedAt,
                    createdAt = t.CreatedAt,
                    activeUsers = uc?.Active ?? 0,
                    totalUsers = uc?.Total ?? 0,
                    activeUsersCount = uc?.Active ?? 0,
                    totalUsersCount = uc?.Total ?? 0,
                    isProtected = t.Id == 3
                };
            }).ToList();

            return Ok(new
            {
                items,
                totalCount,
                page,
                pageSize
            });
        }

        [HttpPost("tenants")]
        public async Task<IActionResult> CreateTenant([FromBody] CreatePlatformTenantRequest? req)
        {
            if (req == null || string.IsNullOrWhiteSpace(req.CompanyName))
                return BadRequest(new { error = "companyName is required." });
            if (string.IsNullOrWhiteSpace(req.AdminEmail) || string.IsNullOrWhiteSpace(req.AdminPassword) || string.IsNullOrWhiteSpace(req.AdminFullName))
                return BadRequest(new { error = "adminFullName, adminEmail, and adminPassword are required." });

            var adminEmail = req.AdminEmail.Trim();
            var tempUser = new AppUser { UserName = adminEmail, Email = adminEmail };
            foreach (var validator in _userManager.PasswordValidators)
            {
                var pwCheck = await validator.ValidateAsync(_userManager, tempUser, req.AdminPassword);
                if (!pwCheck.Succeeded)
                    return BadRequest(new { error = string.Join(" ", pwCheck.Errors.Select(e => e.Description)) });
            }

            var companyName = req.CompanyName.Trim();
            var slug = await BuildUniqueSlugAsync(companyName);
            var planTier = string.IsNullOrWhiteSpace(req.PlanTier) ? "Growth" : req.PlanTier.Trim();
            var billingCycle = string.IsNullOrWhiteSpace(req.BillingCycle) ? "Monthly" : req.BillingCycle.Trim();
            var subDays = req.SubscriptionDays > 0 ? req.SubscriptionDays : 30;
            var maxUsers = req.MaxUsers > 0 ? req.MaxUsers : 25;
            var maxSessions = req.MaxSessionsPerUser > 0 ? req.MaxSessionsPerUser : 3;
            var aiQuota = req.AiMonthlyQuota >= 0 ? req.AiMonthlyQuota : 500;
            var modules = NormalizeModules(req.EnabledModules);
            var now = DateTime.UtcNow;
            var profile = CountryProfileHelper.Get(req.CountryCode);
            var billingCurrency = string.IsNullOrWhiteSpace(req.BillingCurrency)
                ? profile.DefaultCurrency
                : req.BillingCurrency.Trim().ToUpperInvariant();
            if (billingCurrency.Length > 8) billingCurrency = billingCurrency.Substring(0, 8);
            var monthlyFee = req.MonthlyFee ?? req.MonthlyFeePkr ?? profile.DefaultMonthlyFee;

            var tenant = new Tenant
            {
                CompanyName = companyName,
                Slug = slug,
                ContactEmail = string.IsNullOrWhiteSpace(req.ContactEmail) ? adminEmail : req.ContactEmail.Trim(),
                ContactPhone = (req.ContactPhone ?? string.Empty).Trim(),
                City = (req.City ?? string.Empty).Trim(),
                NtnNumber = (req.NtnNumber ?? string.Empty).Trim(),
                Notes = (req.Notes ?? string.Empty).Trim(),
                PlanTier = planTier,
                SubscriptionPlan = planTier,
                MonthlyFeePkr = monthlyFee,
                CountryCode = profile.Code,
                BillingCurrency = billingCurrency,
                BillingCycle = billingCycle,
                AutoSuspendOnOverdue = req.AutoSuspendOnOverdue ?? true,
                AiMonthlyQuota = aiQuota,
                MaxUsers = maxUsers,
                MaxSessionsPerUser = maxSessions,
                EnabledModulesJson = JsonSerializer.Serialize(modules),
                CreatedAt = now,
                TrialStartedAt = string.Equals(planTier, "Trial", StringComparison.OrdinalIgnoreCase) ? now : null,
                SubscriptionExpiresAt = now.AddDays(subDays),
                IsActive = true
            };

            _db.Tenants.Add(tenant);
            await _db.SaveChangesAsync();

            var settings = new TenantSettings
            {
                TenantId = tenant.Id,
                DisplayName = companyName,
                LegalName = string.IsNullOrWhiteSpace(req.LegalName) ? companyName : req.LegalName.Trim(),
                Tagline = "Engineering & Field Operations",
                NtnNumber = tenant.NtnNumber,
                StrnNumber = (req.StrnNumber ?? string.Empty).Trim(),
                Phone = tenant.ContactPhone,
                SupportEmail = tenant.ContactEmail,
                HeadOfficeAddress = tenant.City,
                CountryCode = profile.Code,
                Currency = profile.DefaultCurrency,
                TimeZone = profile.DefaultTimeZone,
                DefaultGstPercent = profile.DefaultPrimaryTaxPercent,
                DefaultProvincialTaxPercent = profile.DefaultSecondaryTaxPercent,
                DefaultIncomeTaxPercent = 0m,
                QuotationPrefix = "QT",
                InvoicePrefix = "INV-",
                EmployeePrefix = "EMP",
                ArfPrefix = "ARF",
                PoPrefix = "PO",
                WorkOrderPrefix = "JOB",
                UseLegacyStaticLetterhead = false,
                WorkflowRulesJson = "{}"
            };
            _db.TenantSettings.Add(settings);

            var headOffice = new Office
            {
                TenantId = tenant.Id,
                Name = "Head Office",
                City = tenant.City,
                Address = tenant.City,
                UpdatedAt = now,
                IsDeleted = false
            };
            _db.Offices.Add(headOffice);
            await _db.SaveChangesAsync();

            if (!await _roleManager.RoleExistsAsync("CEO"))
                await _roleManager.CreateAsync(new IdentityRole("CEO"));

            var ceoUser = new AppUser
            {
                UserName = $"{adminEmail}_{tenant.Id}",
                Email = adminEmail,
                FullName = req.AdminFullName.Trim(),
                Designation = "CEO",
                TenantId = tenant.Id,
                IsActive = true
            };

            var createUserResult = await _userManager.CreateAsync(ceoUser, req.AdminPassword);
            if (!createUserResult.Succeeded)
            {
                return BadRequest(new { error = string.Join(", ", createUserResult.Errors.Select(e => e.Description)) });
            }

            await _userManager.AddToRoleAsync(ceoUser, "CEO");

            AddPlatformAudit("TENANT_CREATED", tenant.Id, tenant.CompanyName, new
            {
                planTier = tenant.PlanTier,
                monthlyFeePkr = tenant.MonthlyFeePkr,
                countryCode = tenant.CountryCode,
                billingCurrency = tenant.BillingCurrency,
                adminEmail = ceoUser.Email,
                maxUsers = tenant.MaxUsers
            });
            await _db.SaveChangesAsync();

            _branding.InvalidateCache(tenant.Id);
            ModuleAccessMiddleware.InvalidateCache(_cache, tenant.Id);

            return Ok(await BuildTenantDetailAsync(tenant, ceoUser.Id));
        }

        [HttpGet("tenants/{id:int}")]
        public async Task<IActionResult> GetTenant(int id)
        {
            var tenant = await _db.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == id);
            if (tenant == null) return NotFound(new { error = "Company not found." });

            return Ok(await BuildTenantDetailAsync(tenant));
        }

        [HttpPut("tenants/{id:int}")]
        public async Task<IActionResult> UpdateTenant(int id, [FromBody] UpdatePlatformTenantRequest? req)
        {
            if (req == null) return BadRequest(new { error = "Request body is required." });

            var tenant = await _db.Tenants.FirstOrDefaultAsync(t => t.Id == id);
            if (tenant == null) return NotFound(new { error = "Company not found." });

            if (!string.IsNullOrWhiteSpace(req.CompanyName))
                tenant.CompanyName = req.CompanyName.Trim();
            if (req.ContactEmail != null)
                tenant.ContactEmail = req.ContactEmail.Trim();
            if (req.ContactPhone != null)
                tenant.ContactPhone = req.ContactPhone.Trim();
            if (req.City != null)
                tenant.City = req.City.Trim();
            if (req.NtnNumber != null)
                tenant.NtnNumber = req.NtnNumber.Trim();
            if (req.Notes != null)
                tenant.Notes = req.Notes.Trim();
            if (!string.IsNullOrWhiteSpace(req.PlanTier))
            {
                tenant.PlanTier = req.PlanTier.Trim();
                tenant.SubscriptionPlan = tenant.PlanTier;
            }
            var updFee = req.MonthlyFee ?? req.MonthlyFeePkr;
            if (updFee.HasValue)
                tenant.MonthlyFeePkr = updFee.Value;
            var previousCountry = CountryProfileHelper.NormalizeCode(tenant.CountryCode);
            if (!string.IsNullOrWhiteSpace(req.CountryCode))
                tenant.CountryCode = CountryProfileHelper.NormalizeCode(req.CountryCode);
            if (!string.IsNullOrWhiteSpace(req.BillingCurrency))
            {
                var bc = req.BillingCurrency.Trim().ToUpperInvariant();
                tenant.BillingCurrency = bc.Length > 8 ? bc.Substring(0, 8) : bc;
            }
            if (!string.IsNullOrWhiteSpace(req.BillingCycle))
                tenant.BillingCycle = req.BillingCycle.Trim();
            if (req.SubscriptionExpiresAt.HasValue)
                tenant.SubscriptionExpiresAt = req.SubscriptionExpiresAt.Value;
            else if (req.SubscriptionDays.HasValue && req.SubscriptionDays.Value > 0)
                tenant.SubscriptionExpiresAt = DateTime.UtcNow.AddDays(req.SubscriptionDays.Value);
            if (req.AutoSuspendOnOverdue.HasValue)
                tenant.AutoSuspendOnOverdue = req.AutoSuspendOnOverdue.Value;
            if (req.MaxUsers.HasValue && req.MaxUsers.Value > 0)
                tenant.MaxUsers = req.MaxUsers.Value;
            if (req.MaxSessionsPerUser.HasValue && req.MaxSessionsPerUser.Value > 0)
                tenant.MaxSessionsPerUser = req.MaxSessionsPerUser.Value;
            if (req.AiMonthlyQuota.HasValue && req.AiMonthlyQuota.Value >= 0)
                tenant.AiMonthlyQuota = req.AiMonthlyQuota.Value;
            if (req.EnabledModules != null)
                tenant.EnabledModulesJson = JsonSerializer.Serialize(NormalizeModules(req.EnabledModules, allowEmpty: true));

            var settings = await _db.TenantSettings.IgnoreQueryFilters().FirstOrDefaultAsync(s => s.TenantId == id);
            if (settings != null)
            {
                if (!string.IsNullOrWhiteSpace(req.CompanyName))
                    settings.DisplayName = tenant.CompanyName;
                if (!string.IsNullOrWhiteSpace(req.LegalName))
                    settings.LegalName = req.LegalName.Trim();
                if (req.NtnNumber != null)
                    settings.NtnNumber = tenant.NtnNumber;
                if (req.StrnNumber != null)
                    settings.StrnNumber = req.StrnNumber.Trim();
                if (req.ContactPhone != null)
                    settings.Phone = tenant.ContactPhone;
                if (req.ContactEmail != null)
                    settings.SupportEmail = tenant.ContactEmail;
                if (!string.IsNullOrWhiteSpace(req.CountryCode))
                {
                    var oldProfile = CountryProfileHelper.Get(previousCountry);
                    var newProfile = CountryProfileHelper.Get(tenant.CountryCode);
                    settings.CountryCode = newProfile.Code;
                    if (!string.Equals(oldProfile.Code, newProfile.Code, StringComparison.OrdinalIgnoreCase))
                    {
                        if (string.Equals(settings.Currency, oldProfile.DefaultCurrency, StringComparison.OrdinalIgnoreCase))
                            settings.Currency = newProfile.DefaultCurrency;
                        if (string.Equals(settings.TimeZone, oldProfile.DefaultTimeZone, StringComparison.OrdinalIgnoreCase))
                            settings.TimeZone = newProfile.DefaultTimeZone;
                    }
                }
            }

            AddPlatformAudit("TENANT_UPDATED", tenant.Id, tenant.CompanyName, new
            {
                planTier = tenant.PlanTier,
                monthlyFeePkr = tenant.MonthlyFeePkr,
                maxUsers = tenant.MaxUsers,
                enabledModules = ModuleAccessMiddleware.ParseModules(tenant.EnabledModulesJson)
            });

            await _db.SaveChangesAsync();

            ModuleAccessMiddleware.InvalidateCache(_cache, id);
            _branding.InvalidateCache(id);

            return Ok(await BuildTenantDetailAsync(tenant));
        }

        [HttpPost("tenants/{id:int}/suspend")]
        public async Task<IActionResult> SuspendTenant(int id, [FromBody] TenantReasonRequest? req)
        {
            var tenant = await _db.Tenants.FirstOrDefaultAsync(t => t.Id == id);
            if (tenant == null) return NotFound(new { error = "Company not found." });

            var reason = string.IsNullOrWhiteSpace(req?.Reason)
                ? "Suspended by platform administrator."
                : req.Reason.Trim();

            tenant.IsActive = false;
            tenant.SuspendedAt = DateTime.UtcNow;
            tenant.SuspensionReason = reason;

            var revokedSessions = await RevokeAllTenantSessionsAsync(id, "tenant_suspended");

            AddPlatformAudit("TENANT_SUSPENDED", tenant.Id, tenant.CompanyName, new { reason, revokedSessions });
            await _db.SaveChangesAsync();

            return Ok(await BuildTenantDetailAsync(tenant));
        }

        [HttpPost("tenants/{id:int}/reactivate")]
        public async Task<IActionResult> ReactivateTenant(int id)
        {
            var tenant = await _db.Tenants.FirstOrDefaultAsync(t => t.Id == id);
            if (tenant == null) return NotFound(new { error = "Company not found." });

            tenant.IsActive = true;
            tenant.SuspendedAt = null;
            tenant.SuspensionReason = null;

            AddPlatformAudit("TENANT_REACTIVATED", tenant.Id, tenant.CompanyName, new { reactivatedAt = DateTime.UtcNow });
            await _db.SaveChangesAsync();

            return Ok(await BuildTenantDetailAsync(tenant));
        }

        [HttpPost("tenants/{id:int}/soft-delete")]
        public async Task<IActionResult> SoftDeleteTenant(int id, [FromBody] TenantReasonRequest? req)
        {
            if (id == 3)
                return BadRequest(new { error = "Protected flagship tenant cannot be deleted." });

            var tenant = await _db.Tenants.FirstOrDefaultAsync(t => t.Id == id);
            if (tenant == null) return NotFound(new { error = "Company not found." });

            tenant.DeletedAt = DateTime.UtcNow;
            tenant.IsActive = false;
            if (!string.IsNullOrWhiteSpace(req?.Reason))
                tenant.SuspensionReason = req.Reason.Trim();

            var revokedSessions = await RevokeAllTenantSessionsAsync(id, "tenant_soft_deleted");

            AddPlatformAudit("TENANT_SOFT_DELETED", tenant.Id, tenant.CompanyName, new
            {
                reason = req?.Reason,
                revokedSessions
            });
            await _db.SaveChangesAsync();

            return Ok(await BuildTenantDetailAsync(tenant));
        }

        [HttpPost("tenants/{id:int}/restore")]
        public async Task<IActionResult> RestoreTenant(int id)
        {
            var tenant = await _db.Tenants.FirstOrDefaultAsync(t => t.Id == id);
            if (tenant == null) return NotFound(new { error = "Company not found." });

            tenant.DeletedAt = null;
            tenant.IsActive = true;
            tenant.SuspendedAt = null;
            tenant.SuspensionReason = null;

            AddPlatformAudit("TENANT_RESTORED", tenant.Id, tenant.CompanyName, new { restoredAt = DateTime.UtcNow });
            await _db.SaveChangesAsync();

            return Ok(await BuildTenantDetailAsync(tenant));
        }

        [HttpPost("tenants/{id:int}/purge")]
        public async Task<IActionResult> PurgeTenant(int id, [FromBody] PurgeTenantRequest? req)
        {
            if (id == 3)
                return BadRequest(new { error = "Protected flagship tenant cannot be deleted." });

            var tenant = await _db.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == id);
            if (tenant == null) return NotFound(new { error = "Company not found." });

            if (tenant.DeletedAt == null)
                return BadRequest(new { error = "Company must be soft-deleted before permanent purge." });

            if (!string.Equals(tenant.CompanyName.Trim(), req?.ConfirmCompanyName?.Trim(), StringComparison.Ordinal))
                return BadRequest(new { error = "Confirmation company name does not match." });

            if (string.IsNullOrWhiteSpace(req?.TotpCode))
                return BadRequest(new { error = "Live TOTP code is required to confirm permanent purge.", code = "invalid_totp" });

            var upperEmail = ActorEmail.ToUpperInvariant();
            var sec = await _db.PlatformAdminSecurities.AsNoTracking()
                .FirstOrDefaultAsync(s => s.Email == upperEmail);
            if (sec == null || sec.TotpConfirmedAt == null || string.IsNullOrWhiteSpace(sec.ProtectedTotpSecret))
                return Unauthorized(new { error = "Authenticator is not configured for this operator.", code = "invalid_totp" });

            string secretBase32;
            try
            {
                secretBase32 = _protector.Unprotect(sec.ProtectedTotpSecret);
            }
            catch
            {
                return Unauthorized(new { error = "Could not verify authenticator secret.", code = "invalid_totp" });
            }

            if (!TotpHelper.VerifyCode(secretBase32, req.TotpCode))
                return BadRequest(new { error = "Invalid live authenticator code.", code = "invalid_totp" });

            var companyName = tenant.CompanyName;
            await RevokeAllTenantSessionsAsync(id, "tenant_purged");

            await _purgeService.PurgeTenantAsync(id);

            ModuleAccessMiddleware.InvalidateCache(_cache, id);
            _branding.InvalidateCache(id);

            AddPlatformAudit("TENANT_PURGED", id, companyName, new
            {
                purgedTenantId = id,
                companyName
            });
            await _db.SaveChangesAsync();

            return Ok(new
            {
                message = $"Company '{companyName}' has been permanently purged.",
                purgedTenantId = id
            });
        }

        [HttpGet("tenants/{id:int}/export")]
        public async Task<IActionResult> ExportTenant(int id)
        {
            var tenant = await _db.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == id);
            if (tenant == null) return NotFound(new { error = "Company not found." });

            var settings = await _db.TenantSettings.IgnoreQueryFilters().AsNoTracking()
                .FirstOrDefaultAsync(s => s.TenantId == id);
            var offices = await _db.Offices.IgnoreQueryFilters().AsNoTracking()
                .Where(x => x.TenantId == id).ToListAsync();

            var users = await _db.Users.AsNoTracking()
                .Where(u => u.TenantId == id)
                .Select(u => new
                {
                    u.Id,
                    u.UserName,
                    u.Email,
                    u.FullName,
                    u.Designation,
                    u.IsActive,
                    u.Region,
                    u.SiteId,
                    u.CustomerId,
                    u.CustomArfLimit
                })
                .ToListAsync();

            var customers = await _db.Customers.IgnoreQueryFilters().AsNoTracking()
                .Where(x => x.TenantId == id).ToListAsync();
            var sites = await _db.Sites.IgnoreQueryFilters().AsNoTracking()
                .Where(x => x.TenantId == id).ToListAsync();
            var products = await _db.Products.IgnoreQueryFilters().AsNoTracking()
                .Where(x => x.TenantId == id).ToListAsync();
            var quotations = await _db.Quotations.IgnoreQueryFilters().AsNoTracking()
                .Include(q => q.Items)
                .Where(x => x.TenantId == id).ToListAsync();
            var salesInvoices = await _db.SalesInvoices.IgnoreQueryFilters().AsNoTracking()
                .Include(i => i.Items)
                .Where(x => x.TenantId == id).ToListAsync();
            var arfs = await _db.AmountRequestForms.IgnoreQueryFilters().AsNoTracking()
                .Include(a => a.Payments)
                .Include(a => a.Returns)
                .Where(x => x.TenantId == id).ToListAsync();
            var expenses = await _db.Expenses.IgnoreQueryFilters().AsNoTracking()
                .Include(e => e.Items)
                .Where(x => x.TenantId == id).ToListAsync();
            var workOrders = await _db.WorkOrders.IgnoreQueryFilters().AsNoTracking()
                .Where(x => x.TenantId == id).ToListAsync();

            using var ms = new MemoryStream();
            using (var zip = new ZipArchive(ms, ZipArchiveMode.Create, leaveOpen: true))
            {
                await WriteZipJsonAsync(zip, "company.json", new
                {
                    exportedAtUtc = DateTime.UtcNow,
                    tenant,
                    settings,
                    offices
                });
                await WriteZipJsonAsync(zip, "users.json", users);
                await WriteZipJsonAsync(zip, "customers.json", customers);
                await WriteZipJsonAsync(zip, "sites.json", sites);
                await WriteZipJsonAsync(zip, "products.json", products);
                await WriteZipJsonAsync(zip, "quotations.json", quotations);
                await WriteZipJsonAsync(zip, "sales_invoices.json", salesInvoices);
                await WriteZipJsonAsync(zip, "arfs.json", arfs);
                await WriteZipJsonAsync(zip, "expenses.json", expenses);
                await WriteZipJsonAsync(zip, "work_orders.json", workOrders);
            }

            AddPlatformAudit("TENANT_EXPORTED", tenant.Id, tenant.CompanyName, new
            {
                usersCount = users.Count,
                customersCount = customers.Count,
                quotationsCount = quotations.Count,
                salesInvoicesCount = salesInvoices.Count
            });
            await _db.SaveChangesAsync();

            return File(ms.ToArray(), "application/zip", $"company-{id}-export.zip");
        }

        [HttpGet("tenants/{id:int}/users")]
        public async Task<IActionResult> GetTenantUsers(int id)
        {
            var exists = await _db.Tenants.AsNoTracking().AnyAsync(t => t.Id == id);
            if (!exists) return NotFound(new { error = "Company not found." });

            var users = await _db.Users.AsNoTracking()
                .Where(u => u.TenantId == id)
                .OrderByDescending(u => u.IsActive)
                .ThenBy(u => u.FullName)
                .ToListAsync();

            var result = new List<object>(users.Count);
            foreach (var u in users)
            {
                var roles = await _userManager.GetRolesAsync(u);
                result.Add(new
                {
                    id = u.Id,
                    fullName = u.FullName,
                    email = u.Email,
                    designation = u.Designation,
                    isActive = u.IsActive,
                    roles,
                    region = u.Region,
                    customArfLimit = u.CustomArfLimit
                });
            }

            return Ok(result);
        }

        [HttpPost("tenants/{id:int}/users")]
        public async Task<IActionResult> CreateTenantUser(int id, [FromBody] CreatePlatformTenantUserRequest? req)
        {
            if (req == null || string.IsNullOrWhiteSpace(req.Email) || string.IsNullOrWhiteSpace(req.Password) || string.IsNullOrWhiteSpace(req.FullName))
                return BadRequest(new { error = "fullName, email, and password are required." });

            var tenant = await _db.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == id);
            if (tenant == null) return NotFound(new { error = "Company not found." });

            var activeCount = await _db.Users.CountAsync(u => u.TenantId == id && u.IsActive);
            if (tenant.MaxUsers > 0 && activeCount >= tenant.MaxUsers)
                return BadRequest(new { error = $"User seat limit ({tenant.MaxUsers}) reached for this company." });

            var email = req.Email.Trim();
            var user = new AppUser
            {
                UserName = $"{email}_{id}",
                Email = email,
                FullName = req.FullName.Trim(),
                Designation = (req.Designation ?? string.Empty).Trim(),
                TenantId = id,
                IsActive = true
            };

            var createRes = await _userManager.CreateAsync(user, req.Password);
            if (!createRes.Succeeded)
                return BadRequest(new { error = string.Join(", ", createRes.Errors.Select(e => e.Description)) });

            var requestedRoles = new List<string>();
            if (req.Roles != null && req.Roles.Length > 0)
                requestedRoles.AddRange(req.Roles.Where(r => !string.IsNullOrWhiteSpace(r)).Select(r => r.Trim()));
            else if (!string.IsNullOrWhiteSpace(req.Role))
                requestedRoles.Add(req.Role.Trim());
            if (requestedRoles.Count == 0)
                requestedRoles.Add("Technician");

            var assignedRoles = new List<string>();
            foreach (var roleName in requestedRoles.Distinct(StringComparer.OrdinalIgnoreCase))
            {
                if (!await _roleManager.RoleExistsAsync(roleName))
                    await _roleManager.CreateAsync(new IdentityRole(roleName));
                await _userManager.AddToRoleAsync(user, roleName);
                assignedRoles.Add(roleName);
            }

            AddPlatformAudit("TENANT_USER_CREATED", tenant.Id, tenant.CompanyName, new
            {
                userId = user.Id,
                email = user.Email,
                roles = assignedRoles
            });
            await _db.SaveChangesAsync();

            return Ok(new
            {
                id = user.Id,
                fullName = user.FullName,
                email = user.Email,
                designation = user.Designation,
                isActive = user.IsActive,
                roles = assignedRoles
            });
        }

        [HttpPost("tenants/{id:int}/users/{userId}/toggle-active")]
        public async Task<IActionResult> ToggleTenantUserActive(int id, string userId)
        {
            var tenant = await _db.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == id);
            if (tenant == null) return NotFound(new { error = "Company not found." });

            var user = await _db.Users.FirstOrDefaultAsync(u => u.Id == userId && u.TenantId == id);
            if (user == null) return NotFound(new { error = "User not found in this company." });

            if (!user.IsActive)
            {
                var activeCount = await _db.Users.CountAsync(u => u.TenantId == id && u.IsActive);
                if (tenant.MaxUsers > 0 && activeCount >= tenant.MaxUsers)
                    return BadRequest(new { error = $"User seat limit ({tenant.MaxUsers}) reached for this company." });
                user.IsActive = true;
            }
            else
            {
                user.IsActive = false;
                await _sessions.RevokeAllForUserAsync(user.Id, "platform_user_deactivated");
            }

            var updateRes = await _userManager.UpdateAsync(user);
            if (!updateRes.Succeeded)
                return BadRequest(new { error = string.Join(", ", updateRes.Errors.Select(e => e.Description)) });

            AddPlatformAudit("TENANT_USER_TOGGLED", tenant.Id, tenant.CompanyName, new
            {
                userId = user.Id,
                email = user.Email,
                isActive = user.IsActive
            });
            await _db.SaveChangesAsync();

            return Ok(new
            {
                id = user.Id,
                email = user.Email,
                isActive = user.IsActive
            });
        }

        [HttpPost("tenants/{id:int}/users/{userId}/reset-password")]
        public async Task<IActionResult> ResetTenantUserPassword(int id, string userId, [FromBody] ResetPlatformTenantUserPasswordRequest? req)
        {
            if (req == null || string.IsNullOrWhiteSpace(req.NewPassword))
                return BadRequest(new { error = "newPassword is required." });

            var tenant = await _db.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == id);
            if (tenant == null) return NotFound(new { error = "Company not found." });

            var user = await _db.Users.FirstOrDefaultAsync(u => u.Id == userId && u.TenantId == id);
            if (user == null) return NotFound(new { error = "User not found in this company." });

            var resetToken = await _userManager.GeneratePasswordResetTokenAsync(user);
            var resetRes = await _userManager.ResetPasswordAsync(user, resetToken, req.NewPassword);
            if (!resetRes.Succeeded)
                return BadRequest(new { error = string.Join(", ", resetRes.Errors.Select(e => e.Description)) });

            await _userManager.SetLockoutEndDateAsync(user, null);
            await _userManager.ResetAccessFailedCountAsync(user);
            await _sessions.RevokeAllForUserAsync(user.Id, "platform_password_reset");

            AddPlatformAudit("TENANT_USER_PASSWORD_RESET", tenant.Id, tenant.CompanyName, new
            {
                userId = user.Id,
                email = user.Email
            });
            await _db.SaveChangesAsync();

            return Ok(new { message = "Password reset successfully." });
        }

        [HttpPost("tenants/{id:int}/impersonate")]
        public async Task<IActionResult> Impersonate(int id, [FromBody] PlatformImpersonateRequest? request)
        {
            if (request == null || string.IsNullOrWhiteSpace(request.Reason))
                return BadRequest(new { error = "A support reason is required for impersonation." });
            if (string.IsNullOrWhiteSpace(request.UserId))
                return BadRequest(new { error = "userId is required." });

            var tenant = await _db.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == id);
            if (tenant == null) return NotFound(new { error = "Company not found." });

            var target = await _db.Users.FirstOrDefaultAsync(u => u.Id == request.UserId && u.TenantId == id);
            if (target == null) return NotFound(new { error = "User not found in this company." });

            var roles = await _userManager.GetRolesAsync(target);
            var ownerEmail = ActorEmail;
            var readOnly = request.ReadOnly;

            var session = await _sessions.CreateAsync(
                target.Id,
                id,
                ClientIp(),
                UserAgent(),
                isImpersonation: true);

            var claims = new List<Claim>
            {
                new Claim(ClaimTypes.NameIdentifier, target.Id),
                new Claim(ClaimTypes.Email, target.Email ?? string.Empty),
                new Claim("email", target.Email ?? string.Empty),
                new Claim(ClaimTypes.Name, target.FullName ?? string.Empty),
                new Claim("FullName", target.FullName ?? string.Empty),
                new Claim("TenantId", id.ToString()),
                new Claim("sid", session.SessionId.ToString()),
                new Claim("impersonatedBy", ownerEmail),
                new Claim("impersonationReadOnly", readOnly ? "true" : "false")
            };
            claims.AddRange(roles.Select(r => new Claim(ClaimTypes.Role, r)));

            var token = _tokens.CreateAccessToken(claims, TimeSpan.FromHours(1));
            var now = DateTime.UtcNow;

            AddPlatformAudit("TENANT_IMPERSONATED", tenant.Id, tenant.CompanyName, new
            {
                targetUserId = target.Id,
                targetEmail = target.Email,
                reason = request.Reason.Trim(),
                readOnly,
                sessionId = session.SessionId
            });

            _db.AuditLogs.Add(new AuditLog
            {
                TenantId = id,
                EntityName = "Impersonation",
                EntityId = 0,
                Action = "Impersonate",
                UserId = ownerEmail,
                Details = $"{ownerEmail} impersonated {target.Email} (tenant {id}, readOnly={readOnly}). Reason: {request.Reason.Trim()}",
                Timestamp = now
            });
            await _db.SaveChangesAsync();

            var settings = await _branding.GetForTenantAsync(id);
            var capSet = await _permissions.GetCapabilitiesForUserAsync(id, target.Id, roles);
            var capabilities = capSet.OrderBy(c => c).ToList();
            var planFeatures = (int)await _subscriptions.GetPlanFeaturesAsync(id);

            return Ok(new
            {
                token,
                expiresInSeconds = 3600,
                readOnly,
                impersonatedBy = ownerEmail,
                user = new
                {
                    id = target.Id,
                    email = target.Email,
                    fullName = target.FullName,
                    designation = target.Designation,
                    roles,
                    capabilities,
                    companyName = settings.DisplayName,
                    planFeatures
                }
            });
        }

        private async Task<int> RevokeAllTenantSessionsAsync(int tenantId, string reason)
        {
            var activeIds = await _db.UserSessions.AsNoTracking()
                .Where(s => s.TenantId == tenantId && s.RevokedAt == null)
                .Select(s => s.Id)
                .ToListAsync();

            foreach (var sid in activeIds)
            {
                await _sessions.RevokeAsync(sid, reason);
            }

            return activeIds.Count;
        }

        private async Task<object> BuildTenantDetailAsync(Tenant t, string? adminUserId = null)
        {
            var settings = await _db.TenantSettings.IgnoreQueryFilters().AsNoTracking()
                .FirstOrDefaultAsync(s => s.TenantId == t.Id);

            var totalUsers = await _db.Users.AsNoTracking().CountAsync(u => u.TenantId == t.Id);
            var activeUsers = await _db.Users.AsNoTracking().CountAsync(u => u.TenantId == t.Id && u.IsActive);
            var quotationsCount = await _db.Quotations.IgnoreQueryFilters().AsNoTracking().CountAsync(q => q.TenantId == t.Id && !q.IsDeleted);
            var workOrdersCount = await _db.WorkOrders.IgnoreQueryFilters().AsNoTracking().CountAsync(w => w.TenantId == t.Id && !w.IsDeleted);
            var invoicesCount = await _db.SalesInvoices.IgnoreQueryFilters().AsNoTracking().CountAsync(i => i.TenantId == t.Id && !i.IsDeleted);
            var arfsCount = await _db.AmountRequestForms.IgnoreQueryFilters().AsNoTracking().CountAsync(a => a.TenantId == t.Id && !a.IsDeleted);
            var expensesCount = await _db.Expenses.IgnoreQueryFilters().AsNoTracking().CountAsync(e => e.TenantId == t.Id && !e.IsDeleted);

            if (adminUserId == null)
            {
                adminUserId = await _db.Users.AsNoTracking()
                    .Where(u => u.TenantId == t.Id && u.IsActive)
                    .OrderBy(u => u.Id)
                    .Select(u => u.Id)
                    .FirstOrDefaultAsync();
            }

            return new
            {
                id = t.Id,
                companyName = t.CompanyName,
                legalName = settings?.LegalName ?? t.CompanyName,
                strnNumber = settings?.StrnNumber ?? string.Empty,
                slug = t.Slug,
                contactEmail = t.ContactEmail,
                contactPhone = t.ContactPhone,
                city = t.City,
                ntnNumber = t.NtnNumber,
                notes = t.Notes,
                planTier = t.PlanTier,
                monthlyFeePkr = t.MonthlyFeePkr,
                monthlyFee = t.MonthlyFeePkr,
                countryCode = t.CountryCode,
                billingCurrency = t.BillingCurrency,
                billingCycle = t.BillingCycle,
                subscriptionExpiresAt = t.SubscriptionExpiresAt,
                autoSuspendOnOverdue = t.AutoSuspendOnOverdue,
                maxUsers = t.MaxUsers,
                maxSessionsPerUser = t.MaxSessionsPerUser,
                aiMonthlyQuota = t.AiMonthlyQuota,
                enabledModules = ModuleAccessMiddleware.ParseModules(t.EnabledModulesJson),
                isActive = t.IsActive,
                status = ComputeStatus(t),
                suspendedAt = t.SuspendedAt,
                suspensionReason = t.SuspensionReason,
                deletedAt = t.DeletedAt,
                createdAt = t.CreatedAt,
                activeUsers,
                totalUsers,
                activeUsersCount = activeUsers,
                totalUsersCount = totalUsers,
                quotationsCount,
                workOrdersCount,
                invoicesCount,
                arfsCount,
                expensesCount,
                adminUserId,
                isProtected = t.Id == 3
            };
        }

        private void AddPlatformAudit(string action, int? targetTenantId, string targetCompanyName, object details)
        {
            _db.PlatformAuditLogs.Add(new PlatformAuditLog
            {
                ActorEmail = ActorEmail,
                Action = action,
                TargetTenantId = targetTenantId,
                TargetCompanyName = targetCompanyName ?? string.Empty,
                DetailsJson = JsonSerializer.Serialize(details),
                IpAddress = ClientIp(),
                CreatedAt = DateTime.UtcNow
            });
        }

        private async Task<string> BuildUniqueSlugAsync(string companyName)
        {
            var baseSlug = Regex.Replace(companyName.ToLowerInvariant(), @"[^a-z0-9]+", "-").Trim('-');
            if (string.IsNullOrEmpty(baseSlug)) baseSlug = "company";
            if (baseSlug.Length > 80) baseSlug = baseSlug[..80].TrimEnd('-');

            var candidate = baseSlug;
            int suffix = 1;
            while (await _db.Tenants.AsNoTracking().AnyAsync(t => t.Slug == candidate))
            {
                suffix++;
                candidate = $"{baseSlug}-{suffix}";
            }
            return candidate;
        }

        private static string ComputeStatus(Tenant t)
        {
            if (t.DeletedAt != null) return "deleted";
            if (!t.IsActive) return "suspended";
            return "active";
        }

        private static string[] NormalizeModules(string[]? modules, bool allowEmpty = false)
        {
            if (modules == null)
                return ModuleAccessMiddleware.DefaultModules;

            var cleaned = modules
                .Where(m => !string.IsNullOrWhiteSpace(m))
                .Select(m => m.Trim().ToLowerInvariant())
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToArray();

            if (cleaned.Length == 0 && !allowEmpty)
                return ModuleAccessMiddleware.DefaultModules;

            return cleaned;
        }

        private static async Task WriteZipJsonAsync<T>(ZipArchive zip, string entryName, T payload)
        {
            var entry = zip.CreateEntry(entryName, CompressionLevel.Optimal);
            await using var entryStream = entry.Open();
            var jsonBytes = JsonSerializer.SerializeToUtf8Bytes(payload, ExportJsonOptions);
            await entryStream.WriteAsync(jsonBytes, 0, jsonBytes.Length);
        }
    }

    public class CreatePlatformTenantRequest
    {
        public string CompanyName { get; set; } = string.Empty;
        public string? LegalName { get; set; }
        public string? NtnNumber { get; set; }
        public string? StrnNumber { get; set; }
        public string? City { get; set; }
        public string? ContactEmail { get; set; }
        public string? ContactPhone { get; set; }
        public string? Notes { get; set; }
        public string PlanTier { get; set; } = "Growth";
        /// <summary>Optional. Defaults to the country profile monthly fee (PK = 25000).</summary>
        public decimal? MonthlyFeePkr { get; set; }
        /// <summary>Alias of MonthlyFeePkr (amount in the tenant billing currency).</summary>
        public decimal? MonthlyFee { get; set; }
        public string? CountryCode { get; set; }
        public string? BillingCurrency { get; set; }
        public string BillingCycle { get; set; } = "Monthly";
        public int SubscriptionDays { get; set; } = 30;
        public int MaxUsers { get; set; } = 25;
        public int MaxSessionsPerUser { get; set; } = 3;
        public int AiMonthlyQuota { get; set; } = 500;
        public bool? AutoSuspendOnOverdue { get; set; }
        public string[]? EnabledModules { get; set; }
        public string AdminFullName { get; set; } = string.Empty;
        public string AdminEmail { get; set; } = string.Empty;
        public string AdminPassword { get; set; } = string.Empty;
    }

    public class UpdatePlatformTenantRequest
    {
        public string? CompanyName { get; set; }
        public string? LegalName { get; set; }
        public string? NtnNumber { get; set; }
        public string? StrnNumber { get; set; }
        public string? City { get; set; }
        public string? ContactEmail { get; set; }
        public string? ContactPhone { get; set; }
        public string? Notes { get; set; }
        public string? PlanTier { get; set; }
        public decimal? MonthlyFeePkr { get; set; }
        public decimal? MonthlyFee { get; set; }
        public string? CountryCode { get; set; }
        public string? BillingCurrency { get; set; }
        public string? BillingCycle { get; set; }
        public DateTime? SubscriptionExpiresAt { get; set; }
        public int? SubscriptionDays { get; set; }
        public bool? AutoSuspendOnOverdue { get; set; }
        public int? MaxUsers { get; set; }
        public int? MaxSessionsPerUser { get; set; }
        public int? AiMonthlyQuota { get; set; }
        public string[]? EnabledModules { get; set; }
    }

    public class TenantReasonRequest
    {
        public string? Reason { get; set; }
    }

    public class PurgeTenantRequest
    {
        public string TotpCode { get; set; } = string.Empty;
        public string ConfirmCompanyName { get; set; } = string.Empty;
    }

    public class CreatePlatformTenantUserRequest
    {
        public string FullName { get; set; } = string.Empty;
        public string Email { get; set; } = string.Empty;
        public string Password { get; set; } = string.Empty;
        public string? Designation { get; set; }
        public string? Role { get; set; }
        public string[]? Roles { get; set; }
    }

    public class ResetPlatformTenantUserPasswordRequest
    {
        public string NewPassword { get; set; } = string.Empty;
    }

    public class PlatformImpersonateRequest
    {
        public string UserId { get; set; } = string.Empty;
        public string Reason { get; set; } = string.Empty;
        public bool ReadOnly { get; set; } = true;
    }
}
