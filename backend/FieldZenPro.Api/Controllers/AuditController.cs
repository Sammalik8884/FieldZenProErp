using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Entities;
using FieldZenPro.Domain.Roles;
using FieldZenPro.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace FieldZenPro.Api.Controllers
{
    [Route("api/[controller]")]
    [ApiController]
    [Authorize(Roles = Roles.Admin + "," + Roles.Manager + "," + Roles.Engineer + "," + Roles.AccountsHead + ",Admin,Manager")]
    public class AuditController : ControllerBase
    {
        private readonly ApplicationDbContext _context;
        private readonly ICurrentUserService _currentUserService;

        public AuditController(ApplicationDbContext context, ICurrentUserService currentUserService)
        {
            _context = context;
            _currentUserService = currentUserService;
        }

        private static string NormalizeActionLabel(string rawAction)
        {
            if (string.IsNullOrWhiteSpace(rawAction)) return "Updated";
            return rawAction.Trim() switch
            {
                "Added" => "Created",
                "Modified" => "Updated",
                "Deleted" => "Deleted",
                _ => rawAction.Trim()
            };
        }

        private static string SynthesizeDetails(AuditLog log)
        {
            if (!string.IsNullOrWhiteSpace(log.Details))
                return log.Details!;

            var action = NormalizeActionLabel(log.Action);
            var friendlyEntity = AuditEntry.FriendlyEntityName(log.EntityName);
            var target = log.EntityId > 0 ? $"{friendlyEntity} #{log.EntityId}" : friendlyEntity;

            if (!string.IsNullOrWhiteSpace(log.NewValue))
            {
                try
                {
                    using var doc = JsonDocument.Parse(log.NewValue);
                    if (doc.RootElement.ValueKind == JsonValueKind.Object)
                    {
                        foreach (var labelKey in new[] { "QuoteNumber", "InvoiceNumber", "ProcurementNumber", "ChequeNumber", "ArfNumber", "LeadNumber", "EmployeeName", "FullName", "Name", "Title" })
                        {
                            if (doc.RootElement.TryGetProperty(labelKey, out var valEl) && valEl.ValueKind == JsonValueKind.String)
                            {
                                var v = valEl.GetString();
                                if (!string.IsNullOrWhiteSpace(v))
                                {
                                    target = $"{friendlyEntity} ({v})";
                                    break;
                                }
                            }
                        }

                        var keys = doc.RootElement.EnumerateObject()
                            .Select(p => p.Name)
                            .Where(k => !AuditEntry.IgnoredProperties.Contains(k) && !string.Equals(k, "Id", StringComparison.OrdinalIgnoreCase))
                            .Take(4)
                            .ToList();

                        if (action == "Updated" && keys.Count > 0)
                            return $"Updated {target} ({string.Join(", ", keys)})";
                    }
                }
                catch
                {
                    // Ignore malformed historical JSON
                }
            }

            return $"{action} {target}";
        }

        [HttpGet("quotation/{id}")]
        public async Task<IActionResult> GetQuotationHistory(int id)
        {
            var tenantId = _currentUserService.TenantId ?? 0;
            var logs = await _context.AuditLogs
                .AsNoTracking()
                .Where(x => x.TenantId == tenantId && x.EntityName == "Quotation" && x.EntityId == id)
                .OrderByDescending(x => x.Timestamp)
                .ToListAsync();

            var userIds = logs.Select(l => l.UserId).Where(u => !string.IsNullOrWhiteSpace(u)).Distinct().ToList();
            var users = await _context.Users
                .AsNoTracking()
                .Where(u => userIds.Contains(u.Id))
                .ToDictionaryAsync(u => u.Id, u => string.IsNullOrWhiteSpace(u.FullName) ? (u.Email ?? "User") : u.FullName);

            var history = logs.Select(x => new
            {
                x.Id,
                Action = NormalizeActionLabel(x.Action),
                Details = SynthesizeDetails(x),
                x.OldValue,
                x.NewValue,
                x.EntityName,
                x.EntityId,
                ChangedBy = x.UserId,
                ChangedByName = users.TryGetValue(x.UserId, out var name) ? name : "System",
                Date = x.Timestamp
            });

            return Ok(history);
        }

        [HttpGet("logs")]
        public async Task<IActionResult> GetPaginatedLogs(
            [FromQuery] int page = 1,
            [FromQuery] int pageSize = 25,
            [FromQuery] string? userId = null,
            [FromQuery] string? entityName = null,
            [FromQuery] string? action = null,
            [FromQuery] string? search = null,
            [FromQuery] DateTime? startDate = null,
            [FromQuery] DateTime? endDate = null,
            [FromQuery] bool onlyUserActions = true)
        {
            var tenantId = _currentUserService.TenantId ?? 0;
            if (tenantId <= 0)
                return Unauthorized(new { error = "Tenant context required." });

            page = Math.Max(1, page);
            pageSize = Math.Clamp(pageSize, 5, 100);

            var tenantUsers = await _context.Users
                .AsNoTracking()
                .Where(u => u.TenantId == tenantId)
                .Select(u => new
                {
                    u.Id,
                    FullName = string.IsNullOrWhiteSpace(u.FullName) ? (u.Email ?? "User") : u.FullName,
                    Email = u.Email ?? string.Empty,
                    Designation = u.Designation ?? string.Empty
                })
                .OrderBy(u => u.FullName)
                .ToListAsync();

            var userMap = tenantUsers.ToDictionary(u => u.Id, u => u);
            var tenantUserIds = tenantUsers.Select(u => u.Id).ToHashSet();

            var baseQuery = _context.AuditLogs
                .AsNoTracking()
                .Where(x => x.TenantId == tenantId);

            if (onlyUserActions)
            {
                baseQuery = baseQuery.Where(x => x.UserId != null && x.UserId != "" && x.UserId != "System");
            }

            if (!string.IsNullOrWhiteSpace(userId))
            {
                baseQuery = baseQuery.Where(x => x.UserId == userId);
            }

            if (!string.IsNullOrWhiteSpace(entityName))
            {
                baseQuery = baseQuery.Where(x => x.EntityName == entityName);
            }

            if (!string.IsNullOrWhiteSpace(action) && !string.Equals(action, "all", StringComparison.OrdinalIgnoreCase))
            {
                var act = action.Trim().ToLowerInvariant();
                if (act == "created")
                    baseQuery = baseQuery.Where(x => x.Action == "Created" || x.Action == "Added" || x.Action == "Invited User");
                else if (act == "updated")
                    baseQuery = baseQuery.Where(x => x.Action == "Updated" || x.Action == "Modified" || x.Action == "Approved" || x.Action == "Updated User & Roles");
                else if (act == "deleted")
                    baseQuery = baseQuery.Where(x => x.Action == "Deleted" || x.Action == "Removed User");
                else if (act == "auth")
                    baseQuery = baseQuery.Where(x => x.EntityName == "Authentication" || x.EntityName == "UserManagement" || x.EntityName == "ApplicationUser");
                else
                    baseQuery = baseQuery.Where(x => x.Action == action);
            }

            if (startDate.HasValue)
            {
                var startUtc = startDate.Value.Date;
                baseQuery = baseQuery.Where(x => x.Timestamp >= startUtc);
            }

            if (endDate.HasValue)
            {
                var endUtc = endDate.Value.Date.AddDays(1).AddTicks(-1);
                baseQuery = baseQuery.Where(x => x.Timestamp <= endUtc);
            }

            if (!string.IsNullOrWhiteSpace(search))
            {
                var term = search.Trim();
                var matchingUserIds = tenantUsers
                    .Where(u => u.FullName.Contains(term, StringComparison.OrdinalIgnoreCase) ||
                                u.Email.Contains(term, StringComparison.OrdinalIgnoreCase))
                    .Select(u => u.Id)
                    .ToList();

                int.TryParse(term.TrimStart('#'), out int parsedEntityId);

                baseQuery = baseQuery.Where(x =>
                    x.EntityName.Contains(term) ||
                    x.Action.Contains(term) ||
                    (x.Details != null && x.Details.Contains(term)) ||
                    (parsedEntityId > 0 && x.EntityId == parsedEntityId) ||
                    (matchingUserIds.Count > 0 && matchingUserIds.Contains(x.UserId)));
            }

            var totalCount = await baseQuery.CountAsync();

            var createdCount = await baseQuery.CountAsync(x => x.Action == "Created" || x.Action == "Added" || x.Action == "Invited User");
            var updatedCount = await baseQuery.CountAsync(x => x.Action == "Updated" || x.Action == "Modified" || x.Action == "Updated User & Roles");
            var deletedCount = await baseQuery.CountAsync(x => x.Action == "Deleted" || x.Action == "Removed User");
            var activeUsersLogged = await baseQuery
                .Where(x => x.UserId != null && x.UserId != "System")
                .Select(x => x.UserId)
                .Distinct()
                .CountAsync();

            var distinctEntities = await _context.AuditLogs
                .AsNoTracking()
                .Where(x => x.TenantId == tenantId && (!onlyUserActions || (x.UserId != null && x.UserId != "System")))
                .Select(x => x.EntityName)
                .Distinct()
                .OrderBy(x => x)
                .ToListAsync();

            var pageRows = await baseQuery
                .OrderByDescending(x => x.Timestamp)
                .ThenByDescending(x => x.Id)
                .Skip((page - 1) * pageSize)
                .Take(pageSize)
                .ToListAsync();

            // Resolve any users outside tenantUsers cache if needed
            var missingUserIds = pageRows
                .Select(r => r.UserId)
                .Where(uid => !string.IsNullOrWhiteSpace(uid) && uid != "System" && !userMap.ContainsKey(uid))
                .Distinct()
                .ToList();

            if (missingUserIds.Count > 0)
            {
                var extras = await _context.Users
                    .AsNoTracking()
                    .Where(u => missingUserIds.Contains(u.Id))
                    .Select(u => new
                    {
                        u.Id,
                        FullName = string.IsNullOrWhiteSpace(u.FullName) ? (u.Email ?? "User") : u.FullName,
                        Email = u.Email ?? string.Empty,
                        Designation = u.Designation ?? string.Empty
                    })
                    .ToListAsync();
                foreach (var ex in extras)
                    userMap[ex.Id] = ex;
            }

            var items = pageRows.Select(x =>
            {
                userMap.TryGetValue(x.UserId ?? string.Empty, out var uInfo);
                return new
                {
                    x.Id,
                    Action = NormalizeActionLabel(x.Action),
                    Details = SynthesizeDetails(x),
                    x.OldValue,
                    x.NewValue,
                    x.EntityName,
                    FriendlyEntityName = AuditEntry.FriendlyEntityName(x.EntityName),
                    x.EntityId,
                    ChangedBy = x.UserId,
                    ChangedByName = uInfo?.FullName ?? (x.UserId == "System" ? "System" : "Team Member"),
                    ChangedByEmail = uInfo?.Email ?? string.Empty,
                    ChangedByDesignation = uInfo?.Designation ?? string.Empty,
                    Date = x.Timestamp
                };
            });

            return Ok(new
            {
                items,
                totalCount,
                page,
                pageSize,
                hasNextPage = page * pageSize < totalCount,
                stats = new
                {
                    total = totalCount,
                    created = createdCount,
                    updated = updatedCount,
                    deleted = deletedCount,
                    activeUsers = activeUsersLogged
                },
                users = tenantUsers,
                entities = distinctEntities.Select(e => new { key = e, label = AuditEntry.FriendlyEntityName(e) })
            });
        }

        [HttpGet("recent")]
        public async Task<IActionResult> GetRecentLogs([FromQuery] string? entityName)
        {
            var tenantId = _currentUserService.TenantId ?? 0;
            var query = _context.AuditLogs
                .AsNoTracking()
                .Where(x => x.TenantId == tenantId && x.UserId != "System");

            if (!string.IsNullOrEmpty(entityName))
            {
                query = query.Where(x => x.EntityName == entityName);
            }

            var logs = await query
                .OrderByDescending(x => x.Timestamp)
                .Take(100)
                .ToListAsync();

            var userIds = logs.Select(l => l.UserId).Where(u => !string.IsNullOrWhiteSpace(u)).Distinct().ToList();
            var users = await _context.Users
                .AsNoTracking()
                .Where(u => userIds.Contains(u.Id))
                .ToDictionaryAsync(u => u.Id, u => string.IsNullOrWhiteSpace(u.FullName) ? (u.Email ?? "User") : u.FullName);

            var history = logs.Select(x => new
            {
                x.Id,
                Action = NormalizeActionLabel(x.Action),
                Details = SynthesizeDetails(x),
                x.OldValue,
                x.NewValue,
                x.EntityName,
                x.EntityId,
                ChangedBy = x.UserId,
                ChangedByName = users.TryGetValue(x.UserId, out var name) ? name : "System",
                Date = x.Timestamp
            });

            return Ok(history);
        }
    }
}
