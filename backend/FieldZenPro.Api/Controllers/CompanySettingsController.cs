using System;
using System.Linq;
using System.Threading.Tasks;
using FieldZenPro.Api.Middleware;
using FieldZenPro.Application.DTOs.Company;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Constants;
using FieldZenPro.Domain.Enums;
using FieldZenPro.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;

namespace FieldZenPro.Api.Controllers
{
    [ApiController]
    [Route("api/company")]
    [Authorize]
    public class CompanySettingsController : ControllerBase
    {
        private readonly ITenantBrandingService _branding;
        private readonly ITenantPermissionService _permissions;
        private readonly ICurrentUserService _currentUser;
        private readonly ApplicationDbContext _db;
        private readonly IMemoryCache _cache;

        public CompanySettingsController(
            ITenantBrandingService branding,
            ITenantPermissionService permissions,
            ICurrentUserService currentUser,
            ApplicationDbContext db,
            IMemoryCache cache)
        {
            _branding = branding;
            _permissions = permissions;
            _currentUser = currentUser;
            _db = db;
            _cache = cache;
        }

        [HttpGet("me")]
        public async Task<IActionResult> GetMyCompanyContext()
        {
            var settings = await _branding.GetCurrentAsync();
            var capabilities = await _permissions.GetCurrentCapabilitiesAsync();
            var tenantId = _currentUser.TenantId ?? 0;
            var enabledModules = tenantId > 0
                ? (await ModuleAccessMiddleware.GetEnabledModulesAsync(_db, _cache, tenantId)).ToArray()
                : ModuleAccessMiddleware.DefaultModules;

            var impersonatedBy = User.FindFirst("impersonatedBy")?.Value;
            var impersonationReadOnly = User.FindFirst("impersonationReadOnly")?.Value == "true";

            return Ok(new
            {
                tenantId = _currentUser.TenantId,
                userId = _currentUser.UserId,
                email = _currentUser.Email,
                roles = _currentUser.Roles.ToList(),
                capabilities = capabilities.OrderBy(c => c).ToList(),
                enabledModules,
                impersonatedBy,
                impersonationReadOnly,
                company = new
                {
                    settings.DisplayName,
                    settings.LegalName,
                    settings.Tagline,
                    settings.NtnNumber,
                    settings.StrnNumber,
                    settings.CountryCode,
                    settings.Currency,
                    settings.TimeZone,
                    settings.DefaultGstPercent,
                    settings.DefaultProvincialTaxPercent,
                    settings.DefaultIncomeTaxPercent,
                    settings.QuotationPrefix,
                    settings.InvoicePrefix,
                    settings.EmployeePrefix,
                    settings.LogoUrl
                }
            });
        }

        [HttpGet("announcements")]
        public async Task<IActionResult> GetAnnouncements()
        {
            var now = DateTime.UtcNow;
            var announcements = await _db.PlatformAnnouncements
                .AsNoTracking()
                .Where(a => a.IsActive && (a.ExpiresAt == null || a.ExpiresAt > now))
                .OrderByDescending(a => a.CreatedAt)
                .Select(a => new
                {
                    id = a.Id,
                    title = a.Title,
                    message = a.Message,
                    severity = a.Severity,
                    expiresAt = a.ExpiresAt,
                    createdAt = a.CreatedAt
                })
                .ToListAsync();

            return Ok(announcements);
        }

        [HttpGet("counters")]
        public async Task<IActionResult> GetCounters()
        {
            if (_currentUser.TenantId == null)
            {
                return Ok(new
                {
                    pendingArfs = 0,
                    pendingArfExceptions = 0,
                    pendingQuotations = 0,
                    pendingExpenses = 0,
                    openWorkOrders = 0,
                    pendingProcurements = 0
                });
            }

            var tenantId = _currentUser.TenantId.Value;

            var pendingArfs = await _db.AmountRequestForms
                .AsNoTracking()
                .CountAsync(a => a.TenantId == tenantId && !a.IsDeleted &&
                                 a.Status != null &&
                                 !a.Status.Contains("Released") &&
                                 !a.Status.Contains("Rejected"));

            var pendingArfExceptions = await _db.ArfExceptionRequests
                .AsNoTracking()
                .CountAsync(e => e.TenantId == tenantId && e.Status == "Pending");

            var pendingQuotations = await _db.Quotations
                .AsNoTracking()
                .CountAsync(q => q.TenantId == tenantId && !q.IsDeleted &&
                                 (q.Status == QuotationStatus.Draft || q.Status == QuotationStatus.PendingApproval));

            var pendingExpenses = await _db.Expenses
                .AsNoTracking()
                .CountAsync(e => e.TenantId == tenantId && !e.IsDeleted && e.Status == "Pending");

            var openWorkOrders = await _db.WorkOrders
                .AsNoTracking()
                .CountAsync(w => w.TenantId == tenantId && !w.IsDeleted &&
                                 w.Status != WorkOrderStatus.Completed &&
                                 w.Status != WorkOrderStatus.Approved &&
                                 w.Status != WorkOrderStatus.Cancelled);

            var pendingProcurements = await _db.ProcurementRequests
                .AsNoTracking()
                .CountAsync(p => p.TenantId == tenantId &&
                                 (p.Status == "PendingRegionalHead" || p.Status == "PendingPDApproval"));

            return Ok(new
            {
                pendingArfs,
                pendingArfExceptions,
                pendingQuotations,
                pendingExpenses,
                openWorkOrders,
                pendingProcurements
            });
        }

        [HttpGet("settings")]
        public async Task<ActionResult<TenantSettingsDto>> GetSettings()
        {
            return Ok(await _branding.GetCurrentAsync());
        }

        [HttpPut("settings")]
        public async Task<ActionResult<TenantSettingsDto>> UpdateSettings([FromBody] TenantSettingsDto dto)
        {
            if (!await _permissions.HasCapabilityAsync(Capabilities.SettingsManage))
                return Forbid();

            return Ok(await _branding.UpdateCurrentAsync(dto));
        }

        [HttpGet("permissions")]
        public async Task<ActionResult<RolePermissionMatrixDto>> GetPermissions()
        {
            if (!await _permissions.HasCapabilityAsync(Capabilities.SettingsManage))
                return Forbid();

            var tenantId = _currentUser.TenantId ?? 0;
            return Ok(await _permissions.GetPermissionMatrixAsync(tenantId));
        }

        [HttpPut("permissions/role")]
        public async Task<IActionResult> UpdateRoleCapability([FromBody] UpdateRoleCapabilityRequest req)
        {
            if (!await _permissions.HasCapabilityAsync(Capabilities.SettingsManage))
                return Forbid();

            var tenantId = _currentUser.TenantId ?? 0;
            await _permissions.SetRoleCapabilityAsync(tenantId, req.RoleName, req.Capability, req.IsGranted);
            return Ok(new { message = "Role capability updated." });
        }

        [HttpPut("permissions/user")]
        public async Task<IActionResult> UpdateUserCapability([FromBody] UpdateUserCapabilityRequest req)
        {
            if (!await _permissions.HasCapabilityAsync(Capabilities.SettingsManage))
                return Forbid();

            var tenantId = _currentUser.TenantId ?? 0;
            await _permissions.SetUserCapabilityAsync(tenantId, req.UserId, req.Capability, req.IsGranted);
            return Ok(new { message = "User capability updated." });
        }
    }
}
