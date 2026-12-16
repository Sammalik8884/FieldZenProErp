using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using FieldZenPro.Application.DTOs.Company;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Constants;
using FieldZenPro.Domain.Entities;
using FieldZenPro.Domain.Entities.System;
using FieldZenPro.Domain.Roles;
using FieldZenPro.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;

namespace FieldZenPro.Infrastructure.Services
{
    public class TenantPermissionService : ITenantPermissionService
    {
        private static readonly TimeSpan CacheTtl = TimeSpan.FromSeconds(30);

        private readonly ApplicationDbContext _db;
        private readonly ICurrentUserService _currentUser;
        private readonly ITenantBrandingService _branding;
        private readonly IMemoryCache _cache;

        public TenantPermissionService(
            ApplicationDbContext db,
            ICurrentUserService currentUser,
            ITenantBrandingService branding,
            IMemoryCache cache)
        {
            _db = db;
            _currentUser = currentUser;
            _branding = branding;
            _cache = cache;
        }

        private string VersionKey(int tenantId) => $"fzp:permver:{tenantId}";
        private int GetVersion(int tenantId) => _cache.TryGetValue(VersionKey(tenantId), out int v) ? v : 1;

        public void InvalidateTenantPermissions(int tenantId)
        {
            _cache.Set(VersionKey(tenantId), GetVersion(tenantId) + 1, TimeSpan.FromHours(6));
        }

        public async Task<IReadOnlySet<string>> GetCurrentCapabilitiesAsync()
        {
            var tenantId = _currentUser.TenantId ?? 0;
            var userId = _currentUser.UserId ?? string.Empty;
            if (tenantId <= 0 || string.IsNullOrEmpty(userId))
                return new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            return await GetCapabilitiesForUserAsync(tenantId, userId, _currentUser.Roles);
        }

        public async Task<bool> HasCapabilityAsync(string capability)
        {
            var caps = await GetCurrentCapabilitiesAsync();
            return caps.Contains(capability);
        }

        public async Task<IReadOnlySet<string>> GetCapabilitiesForUserAsync(int tenantId, string userId, IEnumerable<string> roles)
        {
            var roleList = (roles ?? Enumerable.Empty<string>()).ToList();
            var cacheKey = $"fzp:caps:{tenantId}:{GetVersion(tenantId)}:{userId}:{string.Join(",", roleList)}";
            if (_cache.TryGetValue(cacheKey, out HashSet<string>? cached) && cached != null)
                return cached;

            var effective = new HashSet<string>(Capabilities.GetDefaultCapabilitiesForRoles(roleList), StringComparer.OrdinalIgnoreCase);

            if (tenantId > 0)
            {
                var roleOverrides = await _db.TenantRolePermissions
                    .IgnoreQueryFilters()
                    .AsNoTracking()
                    .Where(p => p.TenantId == tenantId && roleList.Contains(p.RoleName))
                    .ToListAsync();

                foreach (var ro in roleOverrides)
                {
                    if (ro.IsGranted) effective.Add(ro.Capability);
                    else effective.Remove(ro.Capability);
                }

                if (!string.IsNullOrEmpty(userId))
                {
                    var userOverrides = await _db.UserPermissions
                        .IgnoreQueryFilters()
                        .AsNoTracking()
                        .Where(p => p.TenantId == tenantId && p.UserId == userId)
                        .ToListAsync();

                    foreach (var uo in userOverrides)
                    {
                        if (uo.IsGranted) effective.Add(uo.Capability);
                        else effective.Remove(uo.Capability);
                    }
                }
            }

            _cache.Set(cacheKey, effective, CacheTtl);
            return effective;
        }

        public async Task<List<AppUser>> GetWorkflowRecipientsAsync(int tenantId, string stage)
        {
            var settings = await _branding.GetForTenantAsync(tenantId);
            var rules = settings.WorkflowRules ?? new TenantWorkflowRulesDto();

            List<string> configuredEmails = stage.ToLowerInvariant() switch
            {
                "ceo" => rules.CeoEmails,
                "director" => rules.DirectorEmails,
                "accounts" => rules.AccountsNotifyEmails,
                "estimation_lead" => rules.EstimationLeadEmails,
                _ => new List<string>()
            };

            if (configuredEmails != null && configuredEmails.Count > 0)
            {
                var normalized = configuredEmails
                    .Where(e => !string.IsNullOrWhiteSpace(e))
                    .Select(e => e.Trim().ToUpperInvariant())
                    .Distinct()
                    .ToList();

                var byEmail = await _db.Users
                    .AsNoTracking()
                    .Where(u => u.TenantId == tenantId && u.IsActive && u.NormalizedEmail != null && normalized.Contains(u.NormalizedEmail))
                    .ToListAsync();

                if (byEmail.Count > 0) return byEmail;
            }

            string[] fallbackRoles = stage.ToLowerInvariant() switch
            {
                "ceo" => new[] { Roles.Admin },
                "director" => new[] { Roles.Manager, Roles.Admin },
                "accounts" => new[] { Roles.AccountsHead, Roles.AccountsAssistant },
                "estimation_lead" => new[] { Roles.Manager, Roles.Estimation, Roles.Admin },
                _ => new[] { Roles.Admin }
            };

            var usersInRoles = await (
                from u in _db.Users.AsNoTracking()
                join ur in _db.UserRoles.AsNoTracking() on u.Id equals ur.UserId
                join r in _db.Roles.AsNoTracking() on ur.RoleId equals r.Id
                where u.TenantId == tenantId && u.IsActive && r.Name != null && fallbackRoles.Contains(r.Name)
                select u
            ).Distinct().ToListAsync();

            return usersInRoles;
        }

        public async Task<List<string>> GetWorkflowEmailsAsync(int tenantId, string stage)
        {
            var settings = await _branding.GetForTenantAsync(tenantId);
            var rules = settings.WorkflowRules ?? new TenantWorkflowRulesDto();

            List<string> configured = stage.ToLowerInvariant() switch
            {
                "ceo" => rules.CeoEmails,
                "director" => rules.DirectorEmails,
                "accounts" => rules.AccountsNotifyEmails,
                "estimation_lead" => rules.EstimationLeadEmails,
                _ => new List<string>()
            };

            if (configured != null && configured.Any(e => !string.IsNullOrWhiteSpace(e)))
            {
                return configured.Where(e => !string.IsNullOrWhiteSpace(e)).Select(e => e.Trim()).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
            }

            var users = await GetWorkflowRecipientsAsync(tenantId, stage);
            return users
                .Where(u => !string.IsNullOrWhiteSpace(u.Email))
                .Select(u => u.Email!)
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList();
        }

        public async Task<string?> ResolveQuotationApproverEmailAsync(int tenantId, string? submitterEmail)
        {
            var settings = await _branding.GetForTenantAsync(tenantId);
            var rules = settings.WorkflowRules ?? new TenantWorkflowRulesDto();

            if (!string.IsNullOrWhiteSpace(submitterEmail) && rules.SubmitterApproverMap != null)
            {
                var match = rules.SubmitterApproverMap.FirstOrDefault(kv =>
                    string.Equals(kv.Key, submitterEmail.Trim(), StringComparison.OrdinalIgnoreCase));
                if (!string.IsNullOrWhiteSpace(match.Value)) return match.Value.Trim();
            }

            var leads = await GetWorkflowEmailsAsync(tenantId, "estimation_lead");
            return leads.FirstOrDefault();
        }

        public async Task<RolePermissionMatrixDto> GetPermissionMatrixAsync(int tenantId)
        {
            var roleNames = await _db.Roles.AsNoTracking().Where(r => r.Name != null).Select(r => r.Name!).OrderBy(r => r).ToListAsync();
            var roleOverrides = await _db.TenantRolePermissions.IgnoreQueryFilters().AsNoTracking()
                .Where(p => p.TenantId == tenantId)
                .ToListAsync();

            var matrix = new Dictionary<string, List<string>>(StringComparer.OrdinalIgnoreCase);
            foreach (var roleName in roleNames)
            {
                var caps = new HashSet<string>(Capabilities.GetDefaultCapabilitiesForRoles(new[] { roleName }), StringComparer.OrdinalIgnoreCase);
                foreach (var ov in roleOverrides.Where(o => string.Equals(o.RoleName, roleName, StringComparison.OrdinalIgnoreCase)))
                {
                    if (ov.IsGranted) caps.Add(ov.Capability);
                    else caps.Remove(ov.Capability);
                }
                matrix[roleName] = caps.OrderBy(c => c).ToList();
            }

            var userOverrides = await (
                from up in _db.UserPermissions.IgnoreQueryFilters().AsNoTracking()
                join u in _db.Users.AsNoTracking() on up.UserId equals u.Id
                where up.TenantId == tenantId
                orderby u.FullName, up.Capability
                select new UserCapabilityGrantDto
                {
                    UserId = up.UserId,
                    Email = u.Email ?? string.Empty,
                    FullName = u.FullName ?? string.Empty,
                    Capability = up.Capability,
                    IsGranted = up.IsGranted
                }
            ).ToListAsync();

            return new RolePermissionMatrixDto
            {
                AllCapabilities = Capabilities.All.ToList(),
                RoleCapabilities = matrix,
                UserOverrides = userOverrides
            };
        }

        public async Task SetRoleCapabilityAsync(int tenantId, string roleName, string capability, bool isGranted)
        {
            if (!Capabilities.All.Contains(capability, StringComparer.OrdinalIgnoreCase))
                throw new InvalidOperationException($"Unknown capability '{capability}'.");

            var existing = await _db.TenantRolePermissions
                .IgnoreQueryFilters()
                .FirstOrDefaultAsync(p => p.TenantId == tenantId && p.RoleName == roleName && p.Capability == capability);

            if (existing == null)
            {
                _db.TenantRolePermissions.Add(new TenantRolePermission
                {
                    TenantId = tenantId,
                    RoleName = roleName,
                    Capability = capability,
                    IsGranted = isGranted
                });
            }
            else
            {
                existing.IsGranted = isGranted;
            }

            await _db.SaveChangesAsync();
            InvalidateTenantPermissions(tenantId);
        }

        public async Task SetUserCapabilityAsync(int tenantId, string userId, string capability, bool isGranted)
        {
            if (!Capabilities.All.Contains(capability, StringComparer.OrdinalIgnoreCase))
                throw new InvalidOperationException($"Unknown capability '{capability}'.");

            var userExists = await _db.Users.AsNoTracking().AnyAsync(u => u.Id == userId && u.TenantId == tenantId);
            if (!userExists) throw new KeyNotFoundException("User not found in this company.");

            var existing = await _db.UserPermissions
                .IgnoreQueryFilters()
                .FirstOrDefaultAsync(p => p.TenantId == tenantId && p.UserId == userId && p.Capability == capability);

            if (existing == null)
            {
                _db.UserPermissions.Add(new UserPermission
                {
                    TenantId = tenantId,
                    UserId = userId,
                    Capability = capability,
                    IsGranted = isGranted
                });
            }
            else
            {
                existing.IsGranted = isGranted;
            }

            await _db.SaveChangesAsync();
            InvalidateTenantPermissions(tenantId);
        }
    }
}
