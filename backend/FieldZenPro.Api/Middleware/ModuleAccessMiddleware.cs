using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using FieldZenPro.Infrastructure.Persistence;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;

namespace FieldZenPro.Api.Middleware
{
    public class ModuleAccessMiddleware
    {
        private static readonly TimeSpan CacheTtl = TimeSpan.FromSeconds(60);

        public static readonly string[] DefaultModules =
        {
            "crm",
            "quotations",
            "work_orders",
            "finance_arf",
            "inventory_store",
            "procurement",
            "hr_payroll",
            "project_docs",
            "compliance",
            "ai_copilot"
        };

        private static readonly (string ModuleKey, PathString[] Prefixes)[] ModuleRoutes =
        {
            ("quotations", new[] { new PathString("/api/Quotation"), new PathString("/api/SupplyQuotation") }),
            ("work_orders", new[] { new PathString("/api/WorkOrders") }),
            ("finance_arf", new[]
            {
                new PathString("/api/AmountRequestForms"),
                new PathString("/api/ArfExceptions"),
                new PathString("/api/ArfReturns"),
                new PathString("/api/Expenses"),
                new PathString("/api/Cheques")
            }),
            ("inventory_store", new[]
            {
                new PathString("/api/Inventory"),
                new PathString("/api/StoreTools"),
                new PathString("/api/StoreDailyLogs"),
                new PathString("/api/SiteToolStocks")
            }),
            ("procurement", new[]
            {
                new PathString("/api/Procurement"),
                new PathString("/api/PurchaseOrder"),
                new PathString("/api/ItemProcurement"),
                new PathString("/api/MaterialReceiving")
            }),
            ("hr_payroll", new[]
            {
                new PathString("/api/Payroll"),
                new PathString("/api/hrm-integration"),
                new PathString("/api/EmployeeInfo"),
                new PathString("/api/ApplicationForm"),
                new PathString("/api/VehicleTravelForm"),
                new PathString("/api/TimeTracking")
            }),
            ("project_docs", new[]
            {
                new PathString("/api/SiteDocument"),
                new PathString("/api/DailyProgressReport"),
                new PathString("/api/MomMeeting"),
                new PathString("/api/MeetingMinutesExecution"),
                new PathString("/api/ProjectTechnicalHandover"),
                new PathString("/api/ProjectSpotCheckSite")
            }),
            ("compliance", new[]
            {
                new PathString("/api/Compliance"),
                new PathString("/api/Checklists"),
                new PathString("/api/IncidentRecord")
            }),
            ("ai_copilot", new[] { new PathString("/api/ai") })
        };

        private readonly RequestDelegate _next;

        public ModuleAccessMiddleware(RequestDelegate next)
        {
            _next = next;
        }

        public static string CacheKey(int tenantId) => $"fzp:modules:{tenantId}";

        public static void InvalidateCache(IMemoryCache cache, int tenantId)
            => cache.Remove(CacheKey(tenantId));

        public static string[] ParseModules(string? enabledModulesJson)
        {
            if (string.IsNullOrWhiteSpace(enabledModulesJson))
                return DefaultModules;

            try
            {
                var parsed = JsonSerializer.Deserialize<string[]>(enabledModulesJson);
                if (parsed == null) return DefaultModules;
                return parsed
                    .Where(m => !string.IsNullOrWhiteSpace(m))
                    .Select(m => m.Trim().ToLowerInvariant())
                    .Distinct(StringComparer.OrdinalIgnoreCase)
                    .ToArray();
            }
            catch
            {
                return DefaultModules;
            }
        }

        public static async Task<HashSet<string>> GetEnabledModulesAsync(ApplicationDbContext db, IMemoryCache cache, int tenantId)
        {
            if (cache.TryGetValue(CacheKey(tenantId), out HashSet<string>? cached) && cached != null)
                return cached;

            var json = await db.Tenants.AsNoTracking()
                .Where(t => t.Id == tenantId)
                .Select(t => t.EnabledModulesJson)
                .FirstOrDefaultAsync();

            var set = new HashSet<string>(ParseModules(json), StringComparer.OrdinalIgnoreCase);
            cache.Set(CacheKey(tenantId), set, CacheTtl);
            return set;
        }

        public async Task InvokeAsync(HttpContext context, ApplicationDbContext db, IMemoryCache cache)
        {
            if (context.User.Identity?.IsAuthenticated == true)
            {
                var tenantClaim = context.User.FindFirst("TenantId")?.Value;
                if (int.TryParse(tenantClaim, out int tenantId) && tenantId > 0)
                {
                    var matchedModule = MatchModule(context.Request.Path);
                    if (matchedModule != null)
                    {
                        var enabled = await GetEnabledModulesAsync(db, cache, tenantId);
                        if (!enabled.Contains(matchedModule))
                        {
                            context.Response.StatusCode = StatusCodes.Status403Forbidden;
                            await context.Response.WriteAsJsonAsync(new
                            {
                                error = "This module is not enabled for your company plan.",
                                code = "module_disabled",
                                module = matchedModule
                            });
                            return;
                        }
                    }
                }
            }

            await _next(context);
        }

        private static string? MatchModule(PathString path)
        {
            foreach (var (moduleKey, prefixes) in ModuleRoutes)
            {
                foreach (var prefix in prefixes)
                {
                    if (path.StartsWithSegments(prefix, StringComparison.OrdinalIgnoreCase))
                        return moduleKey;
                }
            }
            return null;
        }
    }
}
