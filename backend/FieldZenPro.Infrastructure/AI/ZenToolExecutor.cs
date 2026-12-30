using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using FieldZenPro.Application.DTOs.AI;
using FieldZenPro.Application.DTOs.Company;
using FieldZenPro.Application.DTOs.Finance;
using FieldZenPro.Application.DTOs.Quotations;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Constants;
using FieldZenPro.Domain.Entities;
using FieldZenPro.Domain.Entities.AI;
using FieldZenPro.Domain.Entities.CRM;
using FieldZenPro.Domain.Entities.System;
using FieldZenPro.Domain.Enums;
using FieldZenPro.Domain.Roles;
using FieldZenPro.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace FieldZenPro.Infrastructure.AI
{
    public class ZenToolExecutor : IZenToolExecutor
    {
        private readonly ApplicationDbContext _db;
        private readonly ICurrentUserService _currentUser;
        private readonly ITenantPermissionService _permissions;
        private readonly ITenantBrandingService _branding;
        private readonly IQuotationService _quotationService;
        private readonly IBoqToQuoteService _boqToQuote;
        private readonly IAmountRequestFormService _arfService;
        private readonly IDocumentNumberService _docNumbers;

        private readonly List<int> _createdProposalIds = new();
        private IReadOnlySet<string>? _warmedCapabilities;

        public ZenToolExecutor(
            ApplicationDbContext db,
            ICurrentUserService currentUser,
            ITenantPermissionService permissions,
            ITenantBrandingService branding,
            IQuotationService quotationService,
            IBoqToQuoteService boqToQuote,
            IAmountRequestFormService arfService,
            IDocumentNumberService docNumbers)
        {
            _db = db;
            _currentUser = currentUser;
            _permissions = permissions;
            _branding = branding;
            _quotationService = quotationService;
            _boqToQuote = boqToQuote;
            _arfService = arfService;
            _docNumbers = docNumbers;
        }

        public int? ConversationId { get; set; }
        public IReadOnlyList<int> CreatedProposalIds => _createdProposalIds;

        private (int TenantId, string UserId, string UserEmail) RequireContext()
        {
            var tenantId = _currentUser.TenantId ?? 0;
            var userId = _currentUser.UserId ?? string.Empty;
            if (tenantId <= 0 || string.IsNullOrWhiteSpace(userId))
                throw new UnauthorizedAccessException("Authenticated tenant user context is required.");
            var email = (_currentUser.Email ?? string.Empty).Trim().ToLowerInvariant();
            return (tenantId, userId, email);
        }

        private List<string> GetNormalizedUserRoles()
        {
            var userRoles = _currentUser.Roles?.Where(r => !string.IsNullOrWhiteSpace(r)).Select(r => r.Trim()).ToList()
                            ?? new List<string>();
            if (!string.IsNullOrWhiteSpace(_currentUser.Role))
            {
                var primary = _currentUser.Role.Trim();
                if (!userRoles.Any(r => string.Equals(r, primary, StringComparison.OrdinalIgnoreCase)))
                    userRoles.Add(primary);
            }
            return userRoles;
        }

        private bool HasAnyRole(params string[] roles)
        {
            var userRoles = GetNormalizedUserRoles();
            return userRoles.Any(ur =>
                roles.Any(r => string.Equals(ur, r, StringComparison.OrdinalIgnoreCase)));
        }

        public async Task WarmRoleContextAsync(CancellationToken ct = default)
        {
            try
            {
                _warmedCapabilities = await _permissions.GetCurrentCapabilitiesAsync();
            }
            catch
            {
                _warmedCapabilities = Capabilities.GetDefaultCapabilitiesForRoles(GetNormalizedUserRoles());
            }
        }

        private bool HasCapSync(string capability)
        {
            var caps = _warmedCapabilities ?? Capabilities.GetDefaultCapabilitiesForRoles(GetNormalizedUserRoles());
            return caps.Contains(capability);
        }

        private async Task<bool> HasCapAsync(string capability)
        {
            if (_warmedCapabilities != null)
                return _warmedCapabilities.Contains(capability);
            return await _permissions.HasCapabilityAsync(capability);
        }

        private bool IsCeoSync() =>
            HasAnyRole(Roles.Admin, "Admin") || HasCapSync(Capabilities.CeoOverride);

        private async Task<bool> IsCeoAsync() =>
            HasAnyRole(Roles.Admin, "Admin") || await HasCapAsync(Capabilities.CeoOverride);

        private bool IsExecutiveSync() =>
            IsCeoSync() || HasAnyRole(Roles.Manager, "Manager") || HasCapSync(Capabilities.DirectorApprove);

        private async Task<bool> IsExecutiveAsync() =>
            await IsCeoAsync() || HasAnyRole(Roles.Manager, "Manager") || await HasCapAsync(Capabilities.DirectorApprove);

        private async Task<bool> CanAccessQuotationsModuleAsync() =>
            await IsExecutiveAsync() ||
            HasAnyRole(Roles.Estimation, Roles.Engineer, Roles.Salesman, Roles.RegionalHead, Roles.AccountsHead, Roles.AccountsAssistant) ||
            await HasCapAsync(Capabilities.QuotationsApprove) ||
            await HasCapAsync(Capabilities.SalesTeamView) ||
            await HasCapAsync(Capabilities.AccountsAccess);

        private bool CanAccessQuotationsModuleSync() =>
            IsExecutiveSync() ||
            HasAnyRole(Roles.Estimation, Roles.Engineer, Roles.Salesman, Roles.RegionalHead, Roles.AccountsHead, Roles.AccountsAssistant) ||
            HasCapSync(Capabilities.QuotationsApprove) ||
            HasCapSync(Capabilities.SalesTeamView) ||
            HasCapSync(Capabilities.AccountsAccess);

        private async Task<bool> CanViewAllQuotationsAsync() =>
            await IsExecutiveAsync() ||
            HasAnyRole(Roles.Estimation, Roles.AccountsHead) ||
            await HasCapAsync(Capabilities.QuotationsApprove);

        private async Task<bool> CanCreateQuotationsAsync() =>
            await IsExecutiveAsync() ||
            HasAnyRole(Roles.Estimation, Roles.Engineer, Roles.Salesman) ||
            await HasCapAsync(Capabilities.QuotationsApprove);

        private bool CanCreateQuotationsSync() =>
            IsExecutiveSync() ||
            HasAnyRole(Roles.Estimation, Roles.Engineer, Roles.Salesman) ||
            HasCapSync(Capabilities.QuotationsApprove);

        private async Task<bool> CanViewAllFinanceAsync() =>
            await IsExecutiveAsync() ||
            HasAnyRole(Roles.AccountsHead, Roles.AccountsAssistant) ||
            await HasCapAsync(Capabilities.AccountsAccess);

        private async Task<bool> CanViewAllCustomersAsync() =>
            await IsExecutiveAsync() ||
            HasAnyRole(Roles.RegionalHead, Roles.Estimation, Roles.Engineer, Roles.AccountsHead, Roles.AccountsAssistant) ||
            await HasCapAsync(Capabilities.SalesTeamView) ||
            await HasCapAsync(Capabilities.AccountsAccess) ||
            await HasCapAsync(Capabilities.QuotationsApprove);

        private async Task<bool> CanAccessCustomersToolAsync() =>
            await CanViewAllCustomersAsync() || HasAnyRole(Roles.Salesman);

        private bool CanAccessCustomersToolSync() =>
            IsExecutiveSync() ||
            HasAnyRole(Roles.RegionalHead, Roles.Estimation, Roles.Engineer, Roles.AccountsHead, Roles.AccountsAssistant, Roles.Salesman) ||
            HasCapSync(Capabilities.SalesTeamView) ||
            HasCapSync(Capabilities.AccountsAccess) ||
            HasCapSync(Capabilities.QuotationsApprove);

        private async Task<bool> CanCreateCustomerAsync() =>
            await IsExecutiveAsync() ||
            HasAnyRole(Roles.Salesman);

        private bool CanCreateCustomerSync() =>
            IsExecutiveSync() || HasAnyRole(Roles.Salesman);

        private async Task<bool> CanCreateWorkOrderAsync() =>
            await IsExecutiveAsync();

        private bool CanCreateWorkOrderSync() =>
            IsExecutiveSync();

        private async Task<bool> CanAccessWorkOrdersToolAsync() =>
            await IsExecutiveAsync() ||
            HasAnyRole(Roles.Engineer, Roles.SiteSupervisor, Roles.Technician);

        private bool CanAccessWorkOrdersToolSync() =>
            IsExecutiveSync() ||
            HasAnyRole(Roles.Engineer, Roles.SiteSupervisor, Roles.Technician);

        private async Task<bool> CanViewAllWorkOrdersAsync() =>
            await IsExecutiveAsync() ||
            HasAnyRole(Roles.Engineer, Roles.SiteSupervisor);

        private async Task<bool> CanAccessInventoryToolAsync() =>
            await IsExecutiveAsync() ||
            HasAnyRole(Roles.Estimation, Roles.Engineer, Roles.ProcurementHead, Roles.ProcurementExecutive, Roles.SiteSupervisor, Roles.Technician, Roles.AccountsHead) ||
            await HasCapAsync(Capabilities.ProductsManage);

        private bool CanAccessInventoryToolSync() =>
            IsExecutiveSync() ||
            HasAnyRole(Roles.Estimation, Roles.Engineer, Roles.ProcurementHead, Roles.ProcurementExecutive, Roles.SiteSupervisor, Roles.Technician, Roles.AccountsHead) ||
            HasCapSync(Capabilities.ProductsManage);

        private async Task<bool> CanViewSalesInvoicesAsync() =>
            await IsExecutiveAsync() ||
            HasAnyRole(Roles.AccountsHead, Roles.AccountsAssistant) ||
            await HasCapAsync(Capabilities.AccountsAccess);

        private bool CanViewSalesInvoicesSync() =>
            IsExecutiveSync() ||
            HasAnyRole(Roles.AccountsHead, Roles.AccountsAssistant) ||
            HasCapSync(Capabilities.AccountsAccess);

        private async Task<bool> CanViewChequesAndTreasuryAsync() =>
            await IsExecutiveAsync() ||
            HasAnyRole(Roles.AccountsHead, Roles.AccountsAssistant) ||
            await HasCapAsync(Capabilities.AccountsAccess);

        private bool CanViewChequesAndTreasurySync() =>
            IsExecutiveSync() ||
            HasAnyRole(Roles.AccountsHead, Roles.AccountsAssistant) ||
            HasCapSync(Capabilities.AccountsAccess);

        private async Task<bool> CanViewProcurementAsync() =>
            await IsExecutiveAsync() ||
            HasAnyRole(Roles.RegionalHead, Roles.ProcurementHead, Roles.ProcurementExecutive, Roles.AccountsHead);

        private bool CanViewProcurementSync() =>
            IsExecutiveSync() ||
            HasAnyRole(Roles.RegionalHead, Roles.ProcurementHead, Roles.ProcurementExecutive, Roles.AccountsHead);

        private async Task<bool> CanViewSalesLeadsAsync() =>
            await IsExecutiveAsync() ||
            HasAnyRole(Roles.RegionalHead, Roles.Salesman, Roles.Estimation, Roles.Engineer) ||
            await HasCapAsync(Capabilities.SalesTeamView) ||
            await HasCapAsync(Capabilities.QuotationsApprove);

        private bool CanViewSalesLeadsSync() =>
            IsExecutiveSync() ||
            HasAnyRole(Roles.RegionalHead, Roles.Salesman, Roles.Estimation, Roles.Engineer) ||
            HasCapSync(Capabilities.SalesTeamView) ||
            HasCapSync(Capabilities.QuotationsApprove);

        public string GetRoleScopeDescription()
        {
            if (IsCeoSync())
                return "CEO Full Access (All Modules, Finance, Procurement, Quotations & AI Governance)";
            if (IsExecutiveSync())
                return "Executive Director Scope (Operations, Quotations, Procurement, Work Orders & Finance)";
            if (HasAnyRole(Roles.Salesman))
                return "Salesman Scope (Own Leads, Clients, Quotations, Product Catalog & Own ARFs Only)";
            if (HasAnyRole(Roles.Estimation))
                return "Estimation Engineer Scope (BOQ Portal, Quotations & Pricing History, Catalog & Own ARFs)";
            if (HasAnyRole(Roles.Engineer))
                return "Engineer Scope (Quotations, Engineering Work Orders, Catalog, Stock & Own ARFs)";
            if (HasAnyRole(Roles.AccountsHead, Roles.AccountsAssistant) || HasCapSync(Capabilities.AccountsAccess))
                return "Accounts & Treasury Scope (ARFs, Expenses, Sales Invoices, Cheques & AP Matching)";
            if (HasAnyRole(Roles.ProcurementHead, Roles.ProcurementExecutive))
                return "Procurement Scope (Purchase Orders, Requisitions, Inventory Stock & Own ARFs)";
            if (HasAnyRole(Roles.Technician, Roles.SiteSupervisor))
                return "Field Operations Scope (Assigned Work Orders, Store Stock & Own ARFs)";
            return "Staff Scope (Own ARFs, Own Expenses & Product Catalog)";
        }

        private async Task<(HashSet<int> CustomerIds, HashSet<int> SiteIds)> GetSalesmanVisibleCustomerAndSiteIdsAsync(
            int tenantId,
            string userId,
            CancellationToken ct)
        {
            var customerIds = new HashSet<int>();
            var siteIds = new HashSet<int>();

            var leadLinks = await _db.SalesLeads.AsNoTracking()
                .Where(l => l.TenantId == tenantId && !l.IsDeleted && l.SalesmanUserId == userId)
                .Select(l => new { l.CustomerId, l.SiteId })
                .ToListAsync(ct);

            foreach (var link in leadLinks)
            {
                if (link.CustomerId > 0) customerIds.Add(link.CustomerId);
                if (link.SiteId > 0) siteIds.Add(link.SiteId);
            }

            var quoteLinks = await _db.Quotations.AsNoTracking()
                .Where(q => q.TenantId == tenantId && !q.IsDeleted && q.CreatedByUserId == userId)
                .Select(q => new { q.CustomerId, q.SiteId })
                .ToListAsync(ct);

            foreach (var link in quoteLinks)
            {
                if (link.CustomerId > 0) customerIds.Add(link.CustomerId);
                if (link.SiteId.HasValue && link.SiteId.Value > 0) siteIds.Add(link.SiteId.Value);
            }

            var confirmedProposals = await _db.AiActionProposals.AsNoTracking()
                .Where(p => p.TenantId == tenantId &&
                            p.UserId == userId &&
                            p.ActionType == "CREATE_CUSTOMER" &&
                            p.Status == "Confirmed" &&
                            p.ResultJson != null)
                .Select(p => p.ResultJson!)
                .ToListAsync(ct);

            foreach (var json in confirmedProposals)
            {
                try
                {
                    using var doc = JsonDocument.Parse(json);
                    if (doc.RootElement.TryGetProperty("id", out var idEl) && idEl.TryGetInt32(out int cid) && cid > 0)
                        customerIds.Add(cid);
                }
                catch { }
            }

            if (customerIds.Count > 0)
            {
                var linkedSites = await _db.Sites.AsNoTracking()
                    .Where(s => s.TenantId == tenantId && !s.IsDeleted && customerIds.Contains(s.CustomerId))
                    .Select(s => s.Id)
                    .ToListAsync(ct);
                foreach (var sid in linkedSites) siteIds.Add(sid);
            }

            return (customerIds, siteIds);
        }

        public async Task<string> ExecuteToolAsync(string toolName, string? argumentsJson, CancellationToken ct = default)
        {
            JsonElement args;
            try
            {
                args = string.IsNullOrWhiteSpace(argumentsJson)
                    ? JsonSerializer.Deserialize<JsonElement>("{}")
                    : JsonSerializer.Deserialize<JsonElement>(argumentsJson);
            }
            catch
            {
                args = JsonSerializer.Deserialize<JsonElement>("{}");
            }

            object response = toolName switch
            {
                "get_company_overview" => await GetCompanyOverviewAsync(ct),
                "search_products_catalog" => await SearchProductsCatalogAsync(args, ct),
                "search_quotations_and_history" => await SearchQuotationsAndHistoryAsync(args, ct),
                "query_arfs" => await QueryArfsAsync(args, ct),
                "query_expenses" => await QueryExpensesAsync(args, ct),
                "query_customers_and_sites" => await QueryCustomersAndSitesAsync(args, ct),
                "query_work_orders" => await QueryWorkOrdersAsync(args, ct),
                "query_inventory_and_store" => await QueryInventoryAndStoreAsync(args, ct),
                "query_sales_invoices" => await QuerySalesInvoicesAsync(args, ct),
                "query_sales_leads_and_boqs" => await QuerySalesLeadsAndBoqsAsync(args, ct),
                "query_procurement_and_pos" => await QueryProcurementAndPosAsync(args, ct),
                "query_cheques_and_treasury" => await QueryChequesAndTreasuryAsync(args, ct),
                "propose_create_customer" => await ProposeCreateCustomerAsync(args, ct),
                "propose_create_arf" => await ProposeCreateArfAsync(args, ct),
                "propose_create_work_order" => await ProposeCreateWorkOrderAsync(args, ct),
                "propose_create_draft_quotation" => await ProposeCreateDraftQuotationAsync(args, ct),
                "propose_update_ai_quota" => await ProposeUpdateAiQuotaAsync(args, ct),
                _ => new { error = $"Unknown tool '{toolName}'." }
            };

            return JsonSerializer.Serialize(response);
        }

        // ── READ TOOLS ───────────────────────────────────────────────────────────

        private async Task<object> GetCompanyOverviewAsync(CancellationToken ct)
        {
            var (tenantId, userId, userEmail) = RequireContext();
            var settings = await _branding.GetCurrentAsync();
            bool canViewAllCust = await CanViewAllCustomersAsync();
            bool isSalesmanOnly = !canViewAllCust && HasAnyRole(Roles.Salesman);

            int customersCount = 0;
            int sitesCount = 0;
            if (canViewAllCust)
            {
                customersCount = await _db.Customers.AsNoTracking()
                    .CountAsync(c => c.TenantId == tenantId && !c.IsDeleted, ct);
                sitesCount = await _db.Sites.AsNoTracking()
                    .CountAsync(s => s.TenantId == tenantId && !s.IsDeleted, ct);
            }
            else if (isSalesmanOnly)
            {
                var (myCustIds, mySiteIds) = await GetSalesmanVisibleCustomerAndSiteIdsAsync(tenantId, userId, ct);
                customersCount = myCustIds.Count;
                sitesCount = mySiteIds.Count;
            }

            var productsCount = await _db.Products.AsNoTracking()
                .CountAsync(p => p.TenantId == tenantId && !p.IsDeleted, ct);

            int quotationsCount = 0;
            if (await CanAccessQuotationsModuleAsync())
            {
                var quotesQuery = _db.Quotations.AsNoTracking().Where(q => q.TenantId == tenantId && !q.IsDeleted);
                if (!await CanViewAllQuotationsAsync())
                {
                    if (HasAnyRole(Roles.Salesman))
                    {
                        var myLeadQuoteIds = await _db.SalesLeads.AsNoTracking()
                            .Where(l => l.TenantId == tenantId && !l.IsDeleted && l.SalesmanUserId == userId && l.QuotationId != null)
                            .Select(l => l.QuotationId!.Value)
                            .ToListAsync(ct);
                        quotesQuery = quotesQuery.Where(q => q.CreatedByUserId == userId || myLeadQuoteIds.Contains(q.Id));
                    }
                    else
                    {
                        quotesQuery = quotesQuery.Where(q => q.CreatedByUserId == userId);
                    }
                }
                quotationsCount = await quotesQuery.CountAsync(ct);
            }

            var arfsQuery = _db.AmountRequestForms.AsNoTracking()
                .Where(a => a.TenantId == tenantId && !a.IsDeleted &&
                            !a.Status.Contains("Released") && !a.Status.Contains("Rejected"));
            if (!await CanViewAllFinanceAsync())
            {
                arfsQuery = string.IsNullOrWhiteSpace(userEmail)
                    ? arfsQuery.Where(_ => false)
                    : arfsQuery.Where(a => a.EmployeeEmail != null && a.EmployeeEmail.ToLower() == userEmail);
            }
            var pendingArfsCount = await arfsQuery.CountAsync(ct);

            var expQuery = _db.Expenses.AsNoTracking()
                .Where(e => e.TenantId == tenantId && !e.IsDeleted && e.Status == "Pending");
            if (!await CanViewAllFinanceAsync())
            {
                expQuery = string.IsNullOrWhiteSpace(userEmail)
                    ? expQuery.Where(_ => false)
                    : expQuery.Where(e => e.CreatedByEmail != null && e.CreatedByEmail.ToLower() == userEmail);
            }
            var pendingExpensesCount = await expQuery.CountAsync(ct);

            int openWorkOrdersCount = 0;
            if (await CanAccessWorkOrdersToolAsync())
            {
                var woQuery = _db.WorkOrders.AsNoTracking()
                    .Where(w => w.TenantId == tenantId && !w.IsDeleted &&
                                w.Status != WorkOrderStatus.Completed && w.Status != WorkOrderStatus.Approved);
                if (!await CanViewAllWorkOrdersAsync())
                {
                    woQuery = woQuery.Where(w => w.TechnicianId == userId);
                }
                openWorkOrdersCount = await woQuery.CountAsync(ct);
            }

            var profile = FieldZenPro.Application.Common.CountryProfileHelper.Get(settings.CountryCode);
            return new
            {
                displayName = settings.DisplayName,
                legalName = settings.LegalName,
                countryCode = profile.Code,
                defaultCity = profile.DefaultCity,
                currency = string.IsNullOrWhiteSpace(settings.Currency) ? "PKR" : settings.Currency,
                defaultGstPercent = settings.DefaultGstPercent,
                defaultProvincialTaxPercent = settings.DefaultProvincialTaxPercent,
                defaultIncomeTaxPercent = settings.DefaultIncomeTaxPercent,
                roleScope = GetRoleScopeDescription(),
                counts = new
                {
                    customers = customersCount,
                    sites = sitesCount,
                    products = productsCount,
                    quotations = quotationsCount,
                    pendingArfs = pendingArfsCount,
                    pendingExpenses = pendingExpensesCount,
                    openWorkOrders = openWorkOrdersCount
                }
            };
        }

        private async Task<object> SearchProductsCatalogAsync(JsonElement args, CancellationToken ct)
        {
            var (tenantId, _, _) = RequireContext();
            var queryText = GetStr(args, "query").Trim().ToLowerInvariant();
            var limit = ClampLimit(GetInt(args, "limit", 12));

            var settings = await _branding.GetForTenantAsync(tenantId);
            var profile = FieldZenPro.Application.Common.CountryProfileHelper.Get(settings.CountryCode);
            var currency = string.IsNullOrWhiteSpace(settings.Currency) ? profile.DefaultCurrency : settings.Currency.Trim();
            var qs = await _db.QuotationSettings.AsNoTracking()
                .FirstOrDefaultAsync(x => x.TenantId == tenantId && !x.IsDeleted, ct);
            decimal fxRate = string.Equals(currency, "USD", StringComparison.OrdinalIgnoreCase)
                ? 1.0m
                : (qs != null && qs.DefaultExchangeRate > 0
                    ? qs.DefaultExchangeRate
                    : (string.Equals(profile.Code, "PK", StringComparison.OrdinalIgnoreCase) ? 300m : 1.0m));
            decimal costFactor = qs?.CostFactorPct ?? 60m;
            decimal importPct = qs?.ImportationPct ?? 13.75m;
            decimal transPct = qs?.TransportationPct ?? 2m;
            decimal profitPct = qs?.ProfitPct ?? 15m;

            var q = _db.Products.AsNoTracking().Where(p => p.TenantId == tenantId && !p.IsDeleted);
            if (!string.IsNullOrWhiteSpace(queryText))
            {
                var ignoredWords = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
                {
                    "the", "and", "for", "with", "price", "rate", "quote", "quotation", "nos", "qty", "item", "items"
                };
                var tokens = queryText
                    .Split(new[] { ' ', ',', ';', '|', '\t', '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries)
                    .Where(t => t.Length >= 2 && !ignoredWords.Contains(t))
                    .Distinct()
                    .Take(6)
                    .ToList();

                if (tokens.Count <= 1)
                {
                    var single = tokens.Count == 1 ? tokens[0] : queryText;
                    q = q.Where(p =>
                        (p.Name != null && p.Name.ToLower().Contains(single)) ||
                        (p.ItemCode != null && p.ItemCode.ToLower().Contains(single)) ||
                        (p.SupplierItemCode != null && p.SupplierItemCode.ToLower().Contains(single)) ||
                        (p.Brand != null && p.Brand.ToLower().Contains(single)) ||
                        (p.Category != null && p.Category.Name != null && p.Category.Name.ToLower().Contains(single)) ||
                        (p.Description != null && p.Description.ToLower().Contains(single)));
                }
                else
                {
                    // Multi-keyword OR prefilter in SQL, then rank by token match count in memory so multi-word queries always succeed!
                    var t0 = tokens[0];
                    var t1 = tokens[1];
                    var t2 = tokens.Count > 2 ? tokens[2] : t1;
                    q = q.Where(p =>
                        (p.Name != null && (p.Name.ToLower().Contains(t0) || p.Name.ToLower().Contains(t1) || p.Name.ToLower().Contains(t2))) ||
                        (p.ItemCode != null && (p.ItemCode.ToLower().Contains(t0) || p.ItemCode.ToLower().Contains(t1))) ||
                        (p.Brand != null && (p.Brand.ToLower().Contains(t0) || p.Brand.ToLower().Contains(t1))) ||
                        (p.Description != null && (p.Description.ToLower().Contains(t0) || p.Description.ToLower().Contains(t1))));
                }
            }

            var rawList = await q
                .OrderByDescending(p => p.Id)
                .Take(Math.Max(limit * 4, 40))
                .Select(p => new
                {
                    id = p.Id,
                    itemCode = p.ItemCode,
                    supplierItemCode = p.SupplierItemCode,
                    name = p.Name ?? string.Empty,
                    brand = p.Brand,
                    categoryName = p.Category != null ? p.Category.Name : null,
                    description = p.Description,
                    price = p.Price,
                    costPrice = p.CostPrice,
                    priceAED = p.PriceAED,
                    type = p.Type
                })
                .ToListAsync(ct);

            var rankTokens = string.IsNullOrWhiteSpace(queryText)
                ? Array.Empty<string>()
                : queryText.Split(new[] { ' ', ',', ';', '|', '\t' }, StringSplitOptions.RemoveEmptyEntries);

            var products = rawList
                .Select(p =>
                {
                    bool isImported = p.type == ProductType.Imported ||
                                      (p.priceAED.HasValue && p.priceAED.Value > 0) ||
                                      BoqToQuoteService.IsImportedBrandOrCategory(p.brand, p.categoryName, p.description);
                    string itemType = isImported ? "Imported" : "Local";
                    decimal basePrice = isImported
                        ? (p.price > 0 ? p.price : (p.priceAED.HasValue && p.priceAED.Value > 0 ? p.priceAED.Value : p.costPrice))
                        : (p.price > 0 ? p.price : p.costPrice);
                    decimal calculatedSellingPrice = BoqToQuoteService.ComputeCustomQuoteSellingPrice(
                        basePrice, itemType, fxRate, costFactor, importPct, transPct, profitPct, 2m, 15m);
                    string formattedQuoteName = BoqToQuoteService.FormatCatalogProductQuoteName(p.name, p.brand, p.itemCode);

                    string hay = $"{p.itemCode} {p.supplierItemCode} {p.brand} {p.categoryName} {p.name} {p.description}".ToLowerInvariant();
                    int score = 0;
                    foreach (var rt in rankTokens)
                    {
                        if (!string.IsNullOrWhiteSpace(p.itemCode) && string.Equals(p.itemCode, rt, StringComparison.OrdinalIgnoreCase))
                            score += 50;
                        else if (hay.Contains(rt))
                            score += 10;
                    }

                    return new
                    {
                        score,
                        dto = new
                        {
                            id = p.id,
                            itemCode = p.itemCode,
                            name = p.name,
                            formattedQuoteName,
                            brand = p.brand,
                            category = p.categoryName,
                            description = p.description,
                            itemType,
                            price = p.price,
                            priceAED = p.priceAED,
                            catalogBasePrice = basePrice,
                            catalogBaseCurrency = isImported ? "USD" : currency,
                            calculatedQuotationUnitPrice = calculatedSellingPrice,
                            quotationCurrency = currency,
                            unit = "Nos"
                        }
                    };
                })
                .OrderByDescending(x => x.score)
                .ThenByDescending(x => x.dto.id)
                .Take(limit)
                .Select(x => x.dto)
                .ToList();

            return new { count = products.Count, currency, exchangeRate = fxRate, products };
        }

        private async Task<object> SearchQuotationsAndHistoryAsync(JsonElement args, CancellationToken ct)
        {
            var (tenantId, userId, _) = RequireContext();
            if (!await CanAccessQuotationsModuleAsync())
            {
                return new { error = "Permission denied: Your role does not have permission to view quotations.", code = "permission_denied" };
            }

            var queryText = GetStr(args, "query").Trim().ToLowerInvariant();
            var customerName = GetStr(args, "customerName").Trim().ToLowerInvariant();
            var status = GetStr(args, "status").Trim();
            var limit = ClampLimit(GetInt(args, "limit", 10));

            var query = _db.Quotations.AsNoTracking()
                .Where(q => q.TenantId == tenantId && !q.IsDeleted);

            if (!await CanViewAllQuotationsAsync())
            {
                if (HasAnyRole(Roles.Salesman))
                {
                    var myLeadQuoteIds = await _db.SalesLeads.AsNoTracking()
                        .Where(l => l.TenantId == tenantId && l.SalesmanUserId == userId && l.QuotationId != null)
                        .Select(l => l.QuotationId!.Value)
                        .ToListAsync(ct);
                    query = query.Where(q => q.CreatedByUserId == userId || myLeadQuoteIds.Contains(q.Id));
                }
                else
                {
                    query = query.Where(q => q.CreatedByUserId == userId);
                }
            }

            if (!string.IsNullOrWhiteSpace(customerName))
            {
                query = query.Where(q =>
                    q.Customer != null &&
                    ((q.Customer.CompanyName != null && q.Customer.CompanyName.ToLower().Contains(customerName)) ||
                     (q.Customer.Name != null && q.Customer.Name.ToLower().Contains(customerName))));
            }

            if (!string.IsNullOrWhiteSpace(status) &&
                !string.Equals(status, "all", StringComparison.OrdinalIgnoreCase) &&
                Enum.TryParse<QuotationStatus>(status, true, out var parsedStatus))
            {
                query = query.Where(q => q.Status == parsedStatus);
            }

            if (!string.IsNullOrWhiteSpace(queryText))
            {
                query = query.Where(q =>
                    (q.QuoteNumber != null && q.QuoteNumber.ToLower().Contains(queryText)) ||
                    (q.QuoteHeadline != null && q.QuoteHeadline.ToLower().Contains(queryText)) ||
                    (q.Customer != null && q.Customer.Name != null && q.Customer.Name.ToLower().Contains(queryText)) ||
                    (q.Customer != null && q.Customer.CompanyName != null && q.Customer.CompanyName.ToLower().Contains(queryText)) ||
                    q.Items.Any(i => !i.IsDeleted && i.Description != null && i.Description.ToLower().Contains(queryText)));
            }

            var quotations = await query
                .OrderByDescending(q => q.Id)
                .Take(limit)
                .Select(q => new
                {
                    id = q.Id,
                    quoteNumber = q.QuoteNumber,
                    customerName = q.Customer != null
                        ? (!string.IsNullOrEmpty(q.Customer.CompanyName) ? q.Customer.CompanyName : q.Customer.Name)
                        : "Unknown",
                    quoteHeadline = q.QuoteHeadline,
                    status = q.Status.ToString(),
                    currency = q.Currency,
                    subTotal = q.SubTotal,
                    grandTotal = q.GrandTotal,
                    createdAt = q.CreatedAt
                })
                .ToListAsync(ct);

            var visibleQuoteIds = quotations.Select(q => q.id).ToList();
            var itemsQuery = _db.QuotationsItem.AsNoTracking()
                .Where(i => i.TenantId == tenantId && !i.IsDeleted && i.UnitPrice > 0 && visibleQuoteIds.Contains(i.QuotationId));

            if (!string.IsNullOrWhiteSpace(queryText))
            {
                itemsQuery = itemsQuery.Where(i => i.Description != null && i.Description.ToLower().Contains(queryText));
            }

            var historicalItemPrices = await itemsQuery
                .OrderByDescending(i => i.Id)
                .Take(limit * 2)
                .Select(i => new
                {
                    quoteNumber = i.Quotation != null ? i.Quotation.QuoteNumber : "",
                    customerName = i.Quotation != null && i.Quotation.Customer != null
                        ? (!string.IsNullOrEmpty(i.Quotation.Customer.CompanyName) ? i.Quotation.Customer.CompanyName : i.Quotation.Customer.Name)
                        : "Unknown",
                    description = i.Description,
                    quantity = i.Quantity,
                    unit = i.Unit ?? "Nos",
                    unitPrice = i.UnitPrice,
                    currency = i.Quotation != null ? i.Quotation.Currency : "PKR"
                })
                .ToListAsync(ct);

            return new { quotations, historicalItemPrices };
        }

        private async Task<object> QueryArfsAsync(JsonElement args, CancellationToken ct)
        {
            var (tenantId, _, userEmail) = RequireContext();
            var queryText = GetStr(args, "query").Trim().ToLowerInvariant();
            var status = GetStr(args, "status").Trim().ToLowerInvariant();
            var limit = ClampLimit(GetInt(args, "limit", 10));

            var query = _db.AmountRequestForms.AsNoTracking()
                .Where(a => a.TenantId == tenantId && !a.IsDeleted);

            if (!await CanViewAllFinanceAsync())
            {
                if (string.IsNullOrWhiteSpace(userEmail))
                    return new { count = 0, arfs = Array.Empty<object>() };

                query = query.Where(a => a.EmployeeEmail != null && a.EmployeeEmail.ToLower() == userEmail);
            }

            if (!string.IsNullOrWhiteSpace(queryText))
            {
                query = query.Where(a =>
                    (a.ArfNumber != null && a.ArfNumber.ToLower().Contains(queryText)) ||
                    (a.EmployeeName != null && a.EmployeeName.ToLower().Contains(queryText)) ||
                    (a.PurposeOfAdvance != null && a.PurposeOfAdvance.ToLower().Contains(queryText)) ||
                    (a.ClientName != null && a.ClientName.ToLower().Contains(queryText)) ||
                    (a.CustomSiteName != null && a.CustomSiteName.ToLower().Contains(queryText)) ||
                    (a.Site != null && a.Site.Name != null && a.Site.Name.ToLower().Contains(queryText)));
            }

            if (!string.IsNullOrWhiteSpace(status) && status != "all")
            {
                if (status == "pending")
                    query = query.Where(a => a.Status != null && !a.Status.ToLower().Contains("released") && !a.Status.ToLower().Contains("rejected"));
                else
                    query = query.Where(a => a.Status != null && a.Status.ToLower().Contains(status));
            }

            var arfs = await query
                .OrderByDescending(a => a.CreatedAt)
                .Take(limit)
                .Select(a => new
                {
                    id = a.Id,
                    arfNumber = a.ArfNumber,
                    employeeName = a.EmployeeName,
                    employeeEmail = a.EmployeeEmail,
                    status = a.Status,
                    advanceRequested = a.AdvanceRequested,
                    purposeOfAdvance = a.PurposeOfAdvance,
                    siteName = a.Site != null ? a.Site.Name : a.CustomSiteName,
                    createdAt = a.CreatedAt
                })
                .ToListAsync(ct);

            return new { count = arfs.Count, arfs };
        }

        private async Task<object> QueryExpensesAsync(JsonElement args, CancellationToken ct)
        {
            var (tenantId, _, userEmail) = RequireContext();
            var status = GetStr(args, "status").Trim().ToLowerInvariant();
            var limit = ClampLimit(GetInt(args, "limit", 10));

            var query = _db.Expenses.AsNoTracking()
                .Where(e => e.TenantId == tenantId && !e.IsDeleted);

            if (!await CanViewAllFinanceAsync())
            {
                if (string.IsNullOrWhiteSpace(userEmail))
                    return new { count = 0, expenses = Array.Empty<object>() };

                query = query.Where(e => e.CreatedByEmail != null && e.CreatedByEmail.ToLower() == userEmail);
            }

            if (!string.IsNullOrWhiteSpace(status) && status != "all")
            {
                query = query.Where(e => e.Status != null && e.Status.ToLower().Contains(status));
            }

            var expenses = await query
                .OrderByDescending(e => e.CreatedAt)
                .Take(limit)
                .Select(e => new
                {
                    id = e.Id,
                    createdByEmail = e.CreatedByEmail,
                    status = e.Status,
                    siteName = e.Site != null ? e.Site.Name : null,
                    totalAmount = e.Items.Sum(i => (decimal?)i.Amount) ?? 0m,
                    itemCount = e.Items.Count,
                    createdAt = e.CreatedAt
                })
                .ToListAsync(ct);

            return new { count = expenses.Count, expenses };
        }

        private async Task<object> QueryCustomersAndSitesAsync(JsonElement args, CancellationToken ct)
        {
            var (tenantId, userId, _) = RequireContext();
            if (!await CanAccessCustomersToolAsync())
            {
                return new { error = "Permission denied: Your role does not have access to the CRM customers directory.", code = "permission_denied" };
            }

            var queryText = GetStr(args, "query").Trim().ToLowerInvariant();
            var limit = ClampLimit(GetInt(args, "limit", 10));

            var custQuery = _db.Customers.AsNoTracking().Where(c => c.TenantId == tenantId && !c.IsDeleted);
            var siteQuery = _db.Sites.AsNoTracking().Where(s => s.TenantId == tenantId && !s.IsDeleted);

            if (!await CanViewAllCustomersAsync())
            {
                var (myCustomerIds, mySiteIds) = await GetSalesmanVisibleCustomerAndSiteIdsAsync(tenantId, userId, ct);
                custQuery = custQuery.Where(c => myCustomerIds.Contains(c.Id));
                siteQuery = siteQuery.Where(s => mySiteIds.Contains(s.Id));
            }

            if (!string.IsNullOrWhiteSpace(queryText))
            {
                custQuery = custQuery.Where(c =>
                    (c.Name != null && c.Name.ToLower().Contains(queryText)) ||
                    (c.CompanyName != null && c.CompanyName.ToLower().Contains(queryText)) ||
                    (c.ContactPersonName != null && c.ContactPersonName.ToLower().Contains(queryText)) ||
                    (c.Email != null && c.Email.ToLower().Contains(queryText)) ||
                    (c.Address != null && c.Address.ToLower().Contains(queryText)));

                siteQuery = siteQuery.Where(s =>
                    (s.Name != null && s.Name.ToLower().Contains(queryText)) ||
                    (s.City != null && s.City.ToLower().Contains(queryText)) ||
                    (s.Address != null && s.Address.ToLower().Contains(queryText)));
            }

            var customers = await custQuery
                .OrderByDescending(c => c.Id)
                .Take(limit)
                .Select(c => new
                {
                    id = c.Id,
                    name = c.Name,
                    companyName = !string.IsNullOrEmpty(c.CompanyName) ? c.CompanyName : c.Name,
                    contactPerson = c.ContactPersonName,
                    email = c.Email,
                    phone = c.Phone,
                    address = c.Address
                })
                .ToListAsync(ct);

            var sites = await siteQuery
                .OrderByDescending(s => s.Id)
                .Take(limit)
                .Select(s => new
                {
                    id = s.Id,
                    name = s.Name,
                    city = s.City,
                    address = s.Address,
                    customerId = s.CustomerId
                })
                .ToListAsync(ct);

            return new { customers, sites };
        }

        private async Task<object> QueryWorkOrdersAsync(JsonElement args, CancellationToken ct)
        {
            var (tenantId, userId, _) = RequireContext();
            if (!await CanAccessWorkOrdersToolAsync())
            {
                return new { error = "Permission denied: Your role does not have access to field work orders.", code = "permission_denied" };
            }

            var queryText = GetStr(args, "query").Trim().ToLowerInvariant();
            var status = GetStr(args, "status").Trim();
            var limit = ClampLimit(GetInt(args, "limit", 10));

            var query = _db.WorkOrders.AsNoTracking().Where(w => w.TenantId == tenantId && !w.IsDeleted);
            if (!await CanViewAllWorkOrdersAsync())
            {
                query = query.Where(w => w.TechnicianId == userId);
            }

            if (!string.IsNullOrWhiteSpace(queryText))
            {
                query = query.Where(w =>
                    (w.JobNumber != null && w.JobNumber.ToLower().Contains(queryText)) ||
                    (w.Description != null && w.Description.ToLower().Contains(queryText)));
            }

            if (!string.IsNullOrWhiteSpace(status) &&
                !string.Equals(status, "all", StringComparison.OrdinalIgnoreCase) &&
                Enum.TryParse<WorkOrderStatus>(status, true, out var parsedStatus))
            {
                query = query.Where(w => w.Status == parsedStatus);
            }

            var workOrders = await query
                .OrderByDescending(w => w.Id)
                .Take(limit)
                .Select(w => new
                {
                    id = w.Id,
                    jobNumber = w.JobNumber,
                    description = w.Description,
                    status = w.Status.ToString(),
                    scheduledDate = w.ScheduledDate,
                    technicianName = w.Technician != null ? w.Technician.FullName : null,
                    customerId = w.CustomerId,
                    siteId = w.SiteId
                })
                .ToListAsync(ct);

            return new { count = workOrders.Count, workOrders };
        }

        private async Task<object> QueryInventoryAndStoreAsync(JsonElement args, CancellationToken ct)
        {
            var (tenantId, _, _) = RequireContext();
            if (!await CanAccessInventoryToolAsync())
            {
                return new { error = "Permission denied: Your role does not have access to warehouse stock or store tools.", code = "permission_denied" };
            }

            var queryText = GetStr(args, "query").Trim().ToLowerInvariant();
            var lowStockOnly = GetBool(args, "lowStockOnly");

            var stockQuery = _db.InventoryStocks.AsNoTracking()
                .Where(s => s.TenantId == tenantId && !s.IsDeleted);

            var toolsQuery = _db.StoreTools.AsNoTracking()
                .Where(t => t.TenantId == tenantId && !t.IsDeleted);

            if (!string.IsNullOrWhiteSpace(queryText))
            {
                stockQuery = stockQuery.Where(s =>
                    (s.Product != null && s.Product.Name != null && s.Product.Name.ToLower().Contains(queryText)) ||
                    (s.Product != null && s.Product.ItemCode != null && s.Product.ItemCode.ToLower().Contains(queryText)) ||
                    (s.Warehouse != null && s.Warehouse.Name != null && s.Warehouse.Name.ToLower().Contains(queryText)));

                toolsQuery = toolsQuery.Where(t => t.Description != null && t.Description.ToLower().Contains(queryText));
            }

            if (lowStockOnly)
            {
                stockQuery = stockQuery.Where(s => s.Product != null && s.QuantityOnHand <= s.Product.ReorderLevel);
                toolsQuery = toolsQuery.Where(t => t.CurrentQuantity <= 2);
            }

            var warehouseStock = await stockQuery
                .OrderBy(s => s.QuantityOnHand)
                .Take(15)
                .Select(s => new
                {
                    id = s.Id,
                    productId = s.ProductId,
                    productName = s.Product != null ? s.Product.Name : "Unknown",
                    itemCode = s.Product != null ? s.Product.ItemCode : null,
                    warehouseName = s.Warehouse != null ? s.Warehouse.Name : "Main",
                    quantityOnHand = s.QuantityOnHand,
                    reorderLevel = s.Product != null ? s.Product.ReorderLevel : 0,
                    binLocation = s.BinLocation
                })
                .ToListAsync(ct);

            var storeTools = await toolsQuery
                .OrderByDescending(t => t.Id)
                .Take(15)
                .Select(t => new
                {
                    id = t.Id,
                    description = t.Description,
                    currentQuantity = t.CurrentQuantity,
                    totalQuantity = t.TotalQuantity
                })
                .ToListAsync(ct);

            return new { warehouseStock, storeTools };
        }

        private async Task<object> QuerySalesInvoicesAsync(JsonElement args, CancellationToken ct)
        {
            var (tenantId, _, _) = RequireContext();
            if (!await CanViewSalesInvoicesAsync())
            {
                return new { error = "Permission denied", code = "permission_denied" };
            }

            var queryText = GetStr(args, "query").Trim().ToLowerInvariant();
            var limit = ClampLimit(GetInt(args, "limit", 10));

            var query = _db.SalesInvoices.AsNoTracking()
                .Where(i => i.TenantId == tenantId && !i.IsDeleted);

            if (!string.IsNullOrWhiteSpace(queryText))
            {
                query = query.Where(i =>
                    (i.InvoiceNumber != null && i.InvoiceNumber.ToLower().Contains(queryText)) ||
                    (i.CustomerName != null && i.CustomerName.ToLower().Contains(queryText)) ||
                    (i.ProjectName != null && i.ProjectName.ToLower().Contains(queryText)) ||
                    (i.PoRef != null && i.PoRef.ToLower().Contains(queryText)));
            }

            var invoices = await query
                .OrderByDescending(i => i.Id)
                .Take(limit)
                .Select(i => new
                {
                    id = i.Id,
                    invoiceNumber = i.InvoiceNumber,
                    customerName = i.CustomerName,
                    projectName = i.ProjectName,
                    subTotal = i.SubTotal,
                    gstAmount = i.GstAmount,
                    grandTotal = i.GrandTotal,
                    invoiceDate = i.InvoiceDate
                })
                .ToListAsync(ct);

            return new { count = invoices.Count, invoices };
        }

        private async Task<object> QuerySalesLeadsAndBoqsAsync(JsonElement args, CancellationToken ct)
        {
            var (tenantId, userId, _) = RequireContext();
            if (!await CanViewSalesLeadsAsync())
            {
                return new { error = "Permission denied: Your role does not have access to sales leads or BOQ submittals.", code = "permission_denied" };
            }

            var queryText = GetStr(args, "query").Trim().ToLowerInvariant();
            var status = GetStr(args, "status").Trim();
            var limit = ClampLimit(GetInt(args, "limit", 10));

            var query = _db.SalesLeads.AsNoTracking()
                .Where(l => l.TenantId == tenantId && !l.IsDeleted);

            bool canViewAllLeads = await IsExecutiveAsync() ||
                                   HasAnyRole(Roles.RegionalHead, Roles.Estimation) ||
                                   await HasCapAsync(Capabilities.SalesTeamView) ||
                                   await HasCapAsync(Capabilities.QuotationsApprove);

            if (!canViewAllLeads)
            {
                if (HasAnyRole(Roles.Salesman))
                {
                    query = query.Where(l => l.SalesmanUserId == userId);
                }
                else
                {
                    query = query.Where(l => l.AssignedEstimatorId == userId || l.SalesmanUserId == userId);
                }
            }

            if (!string.IsNullOrWhiteSpace(queryText))
            {
                query = query.Where(l =>
                    (l.LeadNumber != null && l.LeadNumber.ToLower().Contains(queryText)) ||
                    (l.Notes != null && l.Notes.ToLower().Contains(queryText)) ||
                    (l.Customer != null && l.Customer.Name != null && l.Customer.Name.ToLower().Contains(queryText)) ||
                    (l.Customer != null && l.Customer.CompanyName != null && l.Customer.CompanyName.ToLower().Contains(queryText)) ||
                    (l.Site != null && l.Site.Name != null && l.Site.Name.ToLower().Contains(queryText)));
            }

            if (!string.IsNullOrWhiteSpace(status) && !string.Equals(status, "all", StringComparison.OrdinalIgnoreCase))
            {
                if (string.Equals(status, "pending_quotation", StringComparison.OrdinalIgnoreCase))
                {
                    query = query.Where(l => l.QuotationId == null);
                }
                else if (Enum.TryParse<LeadStatus>(status, true, out var parsedStatus))
                {
                    query = query.Where(l => l.Status == parsedStatus);
                }
            }

            var leads = await query
                .OrderByDescending(l => l.Id)
                .Take(limit)
                .Select(l => new
                {
                    id = l.Id,
                    leadNumber = l.LeadNumber,
                    status = l.Status.ToString(),
                    customerName = l.Customer != null
                        ? (!string.IsNullOrEmpty(l.Customer.CompanyName) ? l.Customer.CompanyName : l.Customer.Name)
                        : "Unknown",
                    siteName = l.Site != null ? l.Site.Name : null,
                    salesmanName = l.SalesmanUser != null ? l.SalesmanUser.FullName : null,
                    hasBoq = !string.IsNullOrEmpty(l.BOQFileUrl) || !string.IsNullOrEmpty(l.DrawingsFileUrl),
                    quotationId = l.QuotationId,
                    notes = l.Notes,
                    createdAt = l.CreatedAt
                })
                .ToListAsync(ct);

            return new { count = leads.Count, leads };
        }

        private async Task<object> QueryProcurementAndPosAsync(JsonElement args, CancellationToken ct)
        {
            var (tenantId, _, _) = RequireContext();
            if (!await CanViewProcurementAsync())
            {
                return new { error = "Permission denied: Your role does not have access to procurement requisitions or purchase orders.", code = "permission_denied" };
            }

            var queryText = GetStr(args, "query").Trim().ToLowerInvariant();
            var limit = ClampLimit(GetInt(args, "limit", 10));

            var reqQuery = _db.ProcurementRequests.AsNoTracking()
                .Where(p => p.TenantId == tenantId);
            var poQuery = _db.PurchaseOrders.AsNoTracking()
                .Where(po => po.TenantId == tenantId && !po.IsDeleted);

            if (!string.IsNullOrWhiteSpace(queryText))
            {
                reqQuery = reqQuery.Where(p =>
                    (p.ProcurementNumber != null && p.ProcurementNumber.ToLower().Contains(queryText)) ||
                    (p.SupervisorName != null && p.SupervisorName.ToLower().Contains(queryText)) ||
                    (p.Status != null && p.Status.ToLower().Contains(queryText)));

                poQuery = poQuery.Where(po =>
                    (po.PONumber != null && po.PONumber.ToLower().Contains(queryText)) ||
                    (po.Vendor != null && po.Vendor.Name != null && po.Vendor.Name.ToLower().Contains(queryText)));
            }

            var requisitions = await reqQuery
                .OrderByDescending(p => p.Id)
                .Take(limit)
                .Select(p => new
                {
                    id = p.Id,
                    procurementNumber = p.ProcurementNumber,
                    supervisorName = p.SupervisorName,
                    siteName = p.Site != null ? p.Site.Name : null,
                    status = p.Status,
                    createdAt = p.CreatedAt
                })
                .ToListAsync(ct);

            var purchaseOrders = await poQuery
                .OrderByDescending(po => po.Id)
                .Take(limit)
                .Select(po => new
                {
                    id = po.Id,
                    poNumber = po.PONumber,
                    vendorName = po.Vendor != null ? po.Vendor.Name : "Vendor",
                    status = po.Status.ToString(),
                    totalAmount = po.TotalAmount,
                    orderDate = po.OrderDate
                })
                .ToListAsync(ct);

            return new { requisitions, purchaseOrders };
        }

        private async Task<object> QueryChequesAndTreasuryAsync(JsonElement args, CancellationToken ct)
        {
            var (tenantId, _, _) = RequireContext();
            if (!await CanViewChequesAndTreasuryAsync())
            {
                return new { error = "Permission denied: Your role does not have access to cheque ledgers or treasury balances.", code = "permission_denied" };
            }

            var queryText = GetStr(args, "query").Trim().ToLowerInvariant();
            var limit = ClampLimit(GetInt(args, "limit", 10));

            var query = _db.Cheques.AsNoTracking()
                .Where(c => c.TenantId == tenantId && !c.IsDeleted);

            if (!string.IsNullOrWhiteSpace(queryText))
            {
                query = query.Where(c =>
                    (c.ChequeNumber != null && c.ChequeNumber.ToLower().Contains(queryText)) ||
                    (c.BankName != null && c.BankName.ToLower().Contains(queryText)) ||
                    (c.AccountName != null && c.AccountName.ToLower().Contains(queryText)));
            }

            var cheques = await query
                .OrderByDescending(c => c.Id)
                .Take(limit)
                .Select(c => new
                {
                    id = c.Id,
                    chequeNumber = c.ChequeNumber,
                    bankName = c.BankName,
                    accountName = c.AccountName,
                    initialAmount = c.InitialAmount,
                    disbursedAmount = c.Payments.Sum(p => (decimal?)p.ReleasedAmount) ?? 0m,
                    remainingBalance = c.InitialAmount - (c.Payments.Sum(p => (decimal?)p.ReleasedAmount) ?? 0m),
                    isActive = c.IsActive,
                    createdAt = c.CreatedAt
                })
                .ToListAsync(ct);

            return new { count = cheques.Count, cheques };
        }

        // ── WRITE PROPOSAL TOOLS (NEVER mutate domain tables directly!) ──────────

        private async Task<object> ProposeCreateCustomerAsync(JsonElement args, CancellationToken ct)
        {
            var (tenantId, userId, _) = RequireContext();
            if (!await CanCreateCustomerAsync())
            {
                return new { error = "Permission denied: Only CEO, Project Director, or Salesman can create customers." };
            }

            var companyName = GetStr(args, "companyName").Trim();
            if (string.IsNullOrWhiteSpace(companyName))
                return new { error = "companyName is required." };

            var contactPerson = GetStr(args, "contactPerson").Trim();
            var email = GetStr(args, "email").Trim();
            var phone = GetStr(args, "phone").Trim();
            var city = GetStr(args, "city").Trim();
            var address = GetStr(args, "address").Trim();

            var payload = new
            {
                companyName,
                contactPerson,
                email,
                phone,
                city,
                address
            };

            var summary = string.IsNullOrWhiteSpace(city)
                ? $"Create customer '{companyName}'"
                : $"Create customer '{companyName}' ({city})";

            return await SavePendingProposalAsync(tenantId, userId, "CREATE_CUSTOMER", summary, payload, ct);
        }

        private async Task<object> ProposeCreateArfAsync(JsonElement args, CancellationToken ct)
        {
            var (tenantId, userId, _) = RequireContext();
            var purpose = GetStr(args, "purposeOfAdvance").Trim();
            if (string.IsNullOrWhiteSpace(purpose))
                purpose = "Operational Advance";

            var amount = GetDec(args, "advanceRequested");
            if (amount <= 0)
                return new { error = "advanceRequested must be greater than 0." };

            int? siteId = GetNullableInt(args, "siteId");
            var customSiteName = GetStr(args, "customSiteName").Trim();

            var payload = new
            {
                purposeOfAdvance = purpose,
                advanceRequested = amount,
                siteId,
                customSiteName = string.IsNullOrWhiteSpace(customSiteName) ? "Office / General" : customSiteName
            };

            var settings = await _branding.GetCurrentAsync();
            var cur = string.IsNullOrWhiteSpace(settings.Currency) ? "PKR" : settings.Currency.Trim().ToUpperInvariant();
            var summary = $"Create ARF for {cur} {amount:N0} — {Truncate(purpose, 200)}";
            return await SavePendingProposalAsync(tenantId, userId, "CREATE_ARF", summary, payload, ct);
        }

        private async Task<object> ProposeCreateWorkOrderAsync(JsonElement args, CancellationToken ct)
        {
            var (tenantId, userId, _) = RequireContext();
            if (!await CanCreateWorkOrderAsync())
            {
                return new { error = "Permission denied: Only CEO or Project Director can create work orders." };
            }

            var customerId = GetInt(args, "customerId", 0);
            var siteId = GetNullableInt(args, "siteId");
            var description = GetStr(args, "description").Trim();
            if (string.IsNullOrWhiteSpace(description))
                description = "Scheduled service & inspection";
            var scheduledDate = GetStr(args, "scheduledDate").Trim();

            var payload = new
            {
                customerId,
                siteId,
                description,
                scheduledDate
            };

            var summary = $"Create work order: {Truncate(description, 220)}";
            return await SavePendingProposalAsync(tenantId, userId, "CREATE_WORK_ORDER", summary, payload, ct);
        }

        private async Task<object> ProposeCreateDraftQuotationAsync(JsonElement args, CancellationToken ct)
        {
            var (tenantId, userId, _) = RequireContext();
            if (!await CanCreateQuotationsAsync())
            {
                return new { error = "Permission denied: You do not have permission to create quotations." };
            }

            var customerId = GetInt(args, "customerId", 0);
            var customerName = GetStr(args, "customerName").Trim();
            var siteId = GetNullableInt(args, "siteId");
            var projectCode = GetStr(args, "projectCode").Trim();
            if (string.IsNullOrWhiteSpace(projectCode))
                projectCode = "FPS";

            if (customerId > 0 && !await CanViewAllCustomersAsync() && HasAnyRole(Roles.Salesman))
            {
                var (myCustomerIds, _) = await GetSalesmanVisibleCustomerAndSiteIdsAsync(tenantId, userId, ct);
                if (!myCustomerIds.Contains(customerId))
                {
                    return new { error = "Permission denied: You can only create quotations for your own assigned clients.", code = "permission_denied" };
                }
            }

            var quoteHeadline = GetStr(args, "quoteHeadline").Trim();

            var structuredLines = new List<ZenQuoteLineInput>();
            var itemsList = new List<object>();
            if (args.ValueKind == JsonValueKind.Object &&
                args.TryGetProperty("items", out var itemsEl) &&
                itemsEl.ValueKind == JsonValueKind.Array)
            {
                foreach (var el in itemsEl.EnumerateArray())
                {
                    var desc = GetStr(el, "description").Trim();
                    if (string.IsNullOrWhiteSpace(desc)) continue;
                    var qty = Math.Max(1, GetInt(el, "quantity", 1));
                    decimal? unitPrice = el.TryGetProperty("unitPrice", out var up) &&
                                         up.ValueKind == JsonValueKind.Number &&
                                         up.TryGetDecimal(out var d) &&
                                         d > 0
                        ? d
                        : null;
                    int? productId = GetNullableInt(el, "productId");
                    var unit = GetStr(el, "unit").Trim();
                    var itemType = GetStr(el, "itemType").Trim();
                    var refNo = GetStr(el, "referenceNumber").Trim();

                    structuredLines.Add(new ZenQuoteLineInput
                    {
                        Description = desc,
                        Quantity = qty,
                        ExplicitUnitPrice = unitPrice,
                        ProductId = productId,
                        Unit = string.IsNullOrWhiteSpace(unit) ? "Nos" : unit,
                        RequestedItemType = string.IsNullOrWhiteSpace(itemType) ? null : itemType,
                        ReferenceNumber = string.IsNullOrWhiteSpace(refNo) ? null : refNo
                    });

                    itemsList.Add(new
                    {
                        description = desc,
                        quantity = qty,
                        unitPrice,
                        productId,
                        unit = string.IsNullOrWhiteSpace(unit) ? "Nos" : unit,
                        itemType = string.IsNullOrWhiteSpace(itemType) ? null : itemType,
                        referenceNumber = string.IsNullOrWhiteSpace(refNo) ? null : refNo
                    });
                }
            }

            if (structuredLines.Count == 0)
                return new { error = "At least one quotation line item is required." };

            // Preview live Local & Imported database catalog + historical pricing & detect missing items immediately!
            var preview = await _boqToQuote.PreviewStructuredLinesAsync(
                structuredLines,
                customerId > 0 ? customerId : null,
                string.IsNullOrWhiteSpace(customerName) ? null : customerName,
                ct);

            decimal estSubTotal = preview.Items.Sum(i => i.LineTotal);
            decimal estGst = Math.Round(estSubTotal * (preview.GstPercentage / 100m), 2);
            decimal estGrand = estSubTotal + estGst;

            var payload = new
            {
                customerId = customerId > 0 ? (int?)customerId : null,
                customerName = string.IsNullOrWhiteSpace(customerName) ? null : customerName,
                siteId,
                projectCode,
                quoteHeadline,
                currency = preview.Currency,
                gstPercentage = preview.GstPercentage,
                estimatedSubTotal = estSubTotal,
                estimatedGrandTotal = estGrand,
                matchedCatalogCount = preview.CatalogMatchedCount,
                matchedHistoryCount = preview.HistoricalMatchedCount,
                unmatchedCount = preview.UnmatchedCount,
                unmatchedItems = preview.UnmatchedItems,
                items = itemsList
            };

            var displayHeadline = string.IsNullOrWhiteSpace(quoteHeadline) ? "Draft Quotation" : quoteHeadline;
            var summary = preview.UnmatchedCount > 0
                ? $"Create draft quotation '{Truncate(displayHeadline, 140)}' ({structuredLines.Count} item(s) · {preview.UnmatchedCount} item(s) not in database — highlighted for manual price)"
                : $"Create draft quotation '{Truncate(displayHeadline, 160)}' ({structuredLines.Count} item(s) · {preview.Currency} {estGrand:N2} incl. {preview.GstPercentage}% tax)";

            var saved = await SavePendingProposalAsync(tenantId, userId, "CREATE_DRAFT_QUOTATION", summary, payload, ct);
            return new
            {
                proposal = saved,
                currency = preview.Currency,
                gstPercentage = preview.GstPercentage,
                estimatedSubTotal = estSubTotal,
                estimatedGrandTotal = estGrand,
                catalogMatchedCount = preview.CatalogMatchedCount,
                historicalMatchedCount = preview.HistoricalMatchedCount,
                unmatchedCount = preview.UnmatchedCount,
                unmatchedItems = preview.UnmatchedItems,
                matchedItemsPreview = preview.Items.Select(i => new
                {
                    i.Description,
                    i.MatchedDescription,
                    i.Quantity,
                    i.Unit,
                    i.ItemType,
                    i.UnitPrice,
                    i.LineTotal,
                    i.MatchSource,
                    i.IsMissingFromCatalog
                })
            };
        }

        private async Task<object> ProposeUpdateAiQuotaAsync(JsonElement args, CancellationToken ct)
        {
            var (tenantId, userId, _) = RequireContext();
            if (!await IsCeoAsync())
            {
                return new { error = "Permission denied: Only the CEO can modify company or role AI usage limits.", code = "permission_denied" };
            }

            int? companyQuota = GetNullableInt(args, "companyMonthlyQuota");
            if (!companyQuota.HasValue && args.ValueKind == JsonValueKind.Object &&
                args.TryGetProperty("companyMonthlyQuota", out var cqEl) &&
                cqEl.ValueKind == JsonValueKind.Number && cqEl.TryGetInt32(out int zeroQuota) && zeroQuota == 0)
            {
                companyQuota = 0;
            }

            int? salesmanLimit = GetNullableInt(args, "salesmanMonthlyLimit");
            int? estimationLimit = GetNullableInt(args, "estimationMonthlyLimit");
            int? otherStaffLimit = GetNullableInt(args, "otherStaffMonthlyLimit");
            bool? aiEnabled = args.ValueKind == JsonValueKind.Object && args.TryGetProperty("aiEnabled", out var enEl) &&
                              (enEl.ValueKind == JsonValueKind.True || enEl.ValueKind == JsonValueKind.False)
                ? enEl.GetBoolean()
                : null;

            var payload = new
            {
                companyMonthlyQuota = companyQuota,
                salesmanMonthlyLimit = salesmanLimit,
                estimationMonthlyLimit = estimationLimit,
                otherStaffMonthlyLimit = otherStaffLimit,
                aiEnabled
            };

            var parts = new List<string>();
            if (companyQuota.HasValue) parts.Add($"company limit = {companyQuota.Value}/mo");
            if (salesmanLimit.HasValue) parts.Add($"salesman cap = {salesmanLimit.Value}/mo");
            if (estimationLimit.HasValue) parts.Add($"estimator cap = {estimationLimit.Value}/mo");
            if (otherStaffLimit.HasValue) parts.Add($"staff cap = {otherStaffLimit.Value}/mo");
            if (aiEnabled.HasValue) parts.Add(aiEnabled.Value ? "AI = Enabled" : "AI = Paused");

            var summary = parts.Count > 0
                ? $"Update Zen AI limits ({string.Join(", ", parts)})"
                : "Update Zen AI monthly usage limits";

            return await SavePendingProposalAsync(tenantId, userId, "UPDATE_AI_QUOTA", summary, payload, ct);
        }

        private async Task<object> SavePendingProposalAsync(
            int tenantId,
            string userId,
            string actionType,
            string summary,
            object payload,
            CancellationToken ct)
        {
            var proposal = new AiActionProposal
            {
                TenantId = tenantId,
                ConversationId = ConversationId,
                UserId = userId,
                ActionType = actionType,
                Summary = Truncate(summary, 500),
                PayloadJson = JsonSerializer.Serialize(payload),
                Status = "Pending",
                CreatedAt = DateTime.UtcNow
            };

            _db.AiActionProposals.Add(proposal);
            await _db.SaveChangesAsync(ct);
            _createdProposalIds.Add(proposal.Id);

            return new
            {
                proposalId = proposal.Id,
                actionType = proposal.ActionType,
                summary = proposal.Summary,
                status = proposal.Status
            };
        }

        // ── CONFIRM & CANCEL EXECUTION ───────────────────────────────────────────

        public async Task<AiActionProposalDto> ConfirmProposalAsync(int proposalId, CancellationToken ct = default)
        {
            var (tenantId, userId, _) = RequireContext();

            var proposal = await _db.AiActionProposals
                .FirstOrDefaultAsync(p => p.Id == proposalId && p.TenantId == tenantId && p.UserId == userId, ct);

            if (proposal == null)
                throw new KeyNotFoundException("Action proposal not found.");

            if (!string.Equals(proposal.Status, "Pending", StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException($"Proposal is already '{proposal.Status}' and cannot be confirmed again.");

            var payload = JsonSerializer.Deserialize<JsonElement>(proposal.PayloadJson);

            try
            {
                object execResult = proposal.ActionType switch
                {
                    "CREATE_CUSTOMER" => await ExecuteCreateCustomerAsync(tenantId, payload, ct),
                    "CREATE_ARF" => await ExecuteCreateArfAsync(tenantId, userId, payload, ct),
                    "CREATE_WORK_ORDER" => await ExecuteCreateWorkOrderAsync(tenantId, payload, ct),
                    "CREATE_DRAFT_QUOTATION" => await ExecuteCreateDraftQuotationAsync(tenantId, payload, ct),
                    "UPDATE_AI_QUOTA" => await ExecuteUpdateAiQuotaAsync(tenantId, userId, payload, ct),
                    _ => throw new InvalidOperationException($"Unsupported proposal actionType '{proposal.ActionType}'.")
                };

                proposal.Status = "Confirmed";
                proposal.ExecutedAt = DateTime.UtcNow;
                proposal.ResultJson = JsonSerializer.Serialize(execResult);
                await _db.SaveChangesAsync(ct);

                return MapProposalToDto(proposal);
            }
            catch (UnauthorizedAccessException)
            {
                throw;
            }
            catch (Exception ex)
            {
                proposal.Status = "Failed";
                proposal.ExecutedAt = DateTime.UtcNow;
                proposal.ResultJson = JsonSerializer.Serialize(new { error = ex.Message });
                await _db.SaveChangesAsync(ct);
                throw;
            }
        }

        public async Task<AiActionProposalDto> CancelProposalAsync(int proposalId, CancellationToken ct = default)
        {
            var (tenantId, userId, _) = RequireContext();

            var proposal = await _db.AiActionProposals
                .FirstOrDefaultAsync(p => p.Id == proposalId && p.TenantId == tenantId && p.UserId == userId, ct);

            if (proposal == null)
                throw new KeyNotFoundException("Action proposal not found.");

            if (!string.Equals(proposal.Status, "Pending", StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException($"Proposal is already '{proposal.Status}' and cannot be cancelled.");

            proposal.Status = "Cancelled";
            proposal.ExecutedAt = DateTime.UtcNow;
            await _db.SaveChangesAsync(ct);

            return MapProposalToDto(proposal);
        }

        private async Task<object> ExecuteCreateCustomerAsync(int tenantId, JsonElement payload, CancellationToken ct)
        {
            if (!await CanCreateCustomerAsync())
                throw new UnauthorizedAccessException("Permission denied to create customers.");

            var companyName = GetStr(payload, "companyName").Trim();
            if (string.IsNullOrWhiteSpace(companyName))
                throw new InvalidOperationException("Customer companyName is required.");

            var contactPerson = GetStr(payload, "contactPerson").Trim();
            var email = GetStr(payload, "email").Trim();
            var phone = GetStr(payload, "phone").Trim();
            var city = GetStr(payload, "city").Trim();
            var address = GetStr(payload, "address").Trim();

            var fullAddress = string.IsNullOrWhiteSpace(address)
                ? city
                : (string.IsNullOrWhiteSpace(city) ? address : $"{address}, {city}");

            var customer = new Customer
            {
                TenantId = tenantId,
                Name = companyName,
                CompanyName = companyName,
                ContactPersonName = string.IsNullOrWhiteSpace(contactPerson) ? null : contactPerson,
                Email = email,
                Phone = phone,
                Address = fullAddress,
                SiteName = Truncate(city, 100),
                IsProspect = false,
                UpdatedAt = DateTime.UtcNow
            };

            _db.Customers.Add(customer);
            await _db.SaveChangesAsync(ct);

            return new
            {
                id = customer.Id,
                number = $"CUST-{customer.Id}",
                title = customer.CompanyName ?? customer.Name,
                path = "/customers"
            };
        }

        private async Task<object> ExecuteCreateArfAsync(int tenantId, string userId, JsonElement payload, CancellationToken ct)
        {
            var user = await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == userId && u.TenantId == tenantId, ct);
            var empName = !string.IsNullOrWhiteSpace(user?.FullName) ? user.FullName : (_currentUser.Email ?? "Employee");
            var empEmail = !string.IsNullOrWhiteSpace(user?.Email) ? user.Email! : (_currentUser.Email ?? string.Empty);

            var purpose = GetStr(payload, "purposeOfAdvance").Trim();
            var amount = GetDec(payload, "advanceRequested");
            var siteId = GetNullableInt(payload, "siteId");
            var customSiteName = GetStr(payload, "customSiteName").Trim();

            if (siteId.HasValue && siteId.Value > 0)
            {
                bool validSite = await _db.Sites.AnyAsync(s => s.Id == siteId.Value && s.TenantId == tenantId && !s.IsDeleted, ct);
                if (!validSite) siteId = null;
            }

            var dto = new CreateAmountRequestFormDto
            {
                EmployeeName = empName,
                EmployeeEmail = empEmail,
                AdvanceRequested = amount,
                PurposeOfAdvance = string.IsNullOrWhiteSpace(purpose) ? "Operational Advance" : purpose,
                SiteId = siteId,
                CustomSiteName = siteId.HasValue ? string.Empty : (string.IsNullOrWhiteSpace(customSiteName) ? "Office / General" : customSiteName),
                DateOfFundRequired = DateTime.UtcNow.AddDays(1),
                AccountDetail = "Bank Transfer"
            };

            var created = await _arfService.CreateAsync(dto);
            return new
            {
                id = created.Id,
                number = created.ArfNumber,
                title = created.PurposeOfAdvance,
                path = "/amount-request-forms"
            };
        }

        private async Task<object> ExecuteCreateWorkOrderAsync(int tenantId, JsonElement payload, CancellationToken ct)
        {
            if (!await CanCreateWorkOrderAsync())
                throw new UnauthorizedAccessException("Permission denied to create work orders.");

            int customerId = GetInt(payload, "customerId", 0);
            if (customerId <= 0 || !await _db.Customers.AnyAsync(c => c.Id == customerId && c.TenantId == tenantId && !c.IsDeleted, ct))
            {
                var firstCustomer = await _db.Customers.FirstOrDefaultAsync(c => c.TenantId == tenantId && !c.IsDeleted, ct);
                if (firstCustomer != null)
                {
                    customerId = firstCustomer.Id;
                }
                else
                {
                    var fallbackCustomer = new Customer
                    {
                        TenantId = tenantId,
                        Name = "General Client",
                        CompanyName = "General Client",
                        UpdatedAt = DateTime.UtcNow
                    };
                    _db.Customers.Add(fallbackCustomer);
                    await _db.SaveChangesAsync(ct);
                    customerId = fallbackCustomer.Id;
                }
            }

            int? siteId = GetNullableInt(payload, "siteId");
            if (siteId.HasValue && !await _db.Sites.AnyAsync(s => s.Id == siteId.Value && s.TenantId == tenantId && !s.IsDeleted, ct))
            {
                siteId = null;
            }

            var description = Truncate(GetStr(payload, "description").Trim(), 200);
            if (string.IsNullOrWhiteSpace(description))
                description = "Scheduled service & inspection";

            DateTime scheduledDate = DateTime.UtcNow.AddDays(1);
            var rawDate = GetStr(payload, "scheduledDate").Trim();
            if (!string.IsNullOrWhiteSpace(rawDate) && DateTime.TryParse(rawDate, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var parsedDate))
            {
                scheduledDate = parsedDate;
            }

            var settings = await _branding.GetForTenantAsync(tenantId);
            var woPrefix = string.IsNullOrWhiteSpace(settings.WorkOrderPrefix) ? "JOB" : settings.WorkOrderPrefix.Trim().TrimEnd('-');
            var seq = await _docNumbers.NextAsync(tenantId, "WORK_ORDER", "", async () =>
                (long)(await _db.WorkOrders.MaxAsync(w => (int?)w.Id, ct) ?? 0));
            var jobNumber = $"{woPrefix}-{seq:D5}";

            var workOrder = new WorkOrder
            {
                TenantId = tenantId,
                CustomerId = customerId,
                SiteId = siteId,
                Description = description,
                ScheduledDate = scheduledDate,
                Status = WorkOrderStatus.Created,
                JobNumber = jobNumber,
                CreatedAt = DateTime.UtcNow,
                UpdatedAt = DateTime.UtcNow
            };

            _db.WorkOrders.Add(workOrder);
            await _db.SaveChangesAsync(ct);

            return new
            {
                id = workOrder.Id,
                number = jobNumber,
                title = description,
                path = "/work-orders"
            };
        }

        private async Task<object> ExecuteCreateDraftQuotationAsync(int tenantId, JsonElement payload, CancellationToken ct)
        {
            if (!await CanCreateQuotationsAsync())
                throw new UnauthorizedAccessException("Permission denied to create quotations.");

            var (_, userId, _) = RequireContext();
            bool canViewAllCust = await CanViewAllCustomersAsync();
            HashSet<int>? salesmanCustIds = null;
            if (!canViewAllCust && HasAnyRole(Roles.Salesman))
            {
                (salesmanCustIds, _) = await GetSalesmanVisibleCustomerAndSiteIdsAsync(tenantId, userId, ct);
            }

            int customerId = GetInt(payload, "customerId", 0);
            string customerName = GetStr(payload, "customerName").Trim();
            int? siteId = GetNullableInt(payload, "siteId");
            string projectCode = GetStr(payload, "projectCode").Trim();
            string headline = GetStr(payload, "quoteHeadline").Trim();

            if (customerId > 0 && salesmanCustIds != null && !salesmanCustIds.Contains(customerId))
            {
                throw new UnauthorizedAccessException("Permission denied: You can only create quotations for your own assigned clients.");
            }

            // If Salesman did not specify customerId or customerName, default to their first visible client if available
            if (customerId <= 0 && string.IsNullOrWhiteSpace(customerName) && salesmanCustIds != null && salesmanCustIds.Count > 0)
            {
                var ownFirst = await _db.Customers.AsNoTracking()
                    .Where(c => c.TenantId == tenantId && !c.IsDeleted && salesmanCustIds.Contains(c.Id))
                    .Select(c => (int?)c.Id)
                    .FirstOrDefaultAsync(ct);
                if (ownFirst.HasValue)
                    customerId = ownFirst.Value;
            }

            var structuredLines = new List<ZenQuoteLineInput>();
            if (payload.TryGetProperty("items", out var itemsEl) && itemsEl.ValueKind == JsonValueKind.Array)
            {
                foreach (var el in itemsEl.EnumerateArray())
                {
                    var desc = GetStr(el, "description").Trim();
                    if (string.IsNullOrWhiteSpace(desc)) continue;

                    int qty = Math.Max(1, GetInt(el, "quantity", 1));
                    int? productId = GetNullableInt(el, "productId");
                    decimal? unitPrice = el.TryGetProperty("unitPrice", out var up) &&
                                         up.ValueKind == JsonValueKind.Number &&
                                         up.TryGetDecimal(out var d) &&
                                         d > 0
                        ? d
                        : null;
                    var unit = GetStr(el, "unit").Trim();
                    var itemType = GetStr(el, "itemType").Trim();
                    var refNo = GetStr(el, "referenceNumber").Trim();

                    structuredLines.Add(new ZenQuoteLineInput
                    {
                        Description = desc,
                        Quantity = qty,
                        ProductId = productId,
                        ExplicitUnitPrice = unitPrice,
                        Unit = string.IsNullOrWhiteSpace(unit) ? "Nos" : unit,
                        RequestedItemType = string.IsNullOrWhiteSpace(itemType) ? null : itemType,
                        ReferenceNumber = string.IsNullOrWhiteSpace(refNo) ? null : refNo
                    });
                }
            }

            var created = await _boqToQuote.GenerateFromStructuredLinesAsync(
                structuredLines,
                new BoqQuoteCreationOptions
                {
                    CustomerId = customerId > 0 ? customerId : null,
                    CustomerName = string.IsNullOrWhiteSpace(customerName) ? null : customerName,
                    SiteId = siteId,
                    ProjectCode = string.IsNullOrWhiteSpace(projectCode) ? "FPS" : projectCode,
                    QuoteHeadline = headline
                },
                ct);

            return new
            {
                id = created.QuotationId,
                number = created.QuoteNumber,
                title = created.QuoteNumber,
                unmatchedCount = created.UnmatchedCount,
                unmatchedItems = created.UnmatchedItems,
                path = created.EditPath
            };
        }

        private async Task<object> ExecuteUpdateAiQuotaAsync(int tenantId, string userId, JsonElement payload, CancellationToken ct)
        {
            if (!await IsCeoAsync())
                throw new UnauthorizedAccessException("Only the CEO can update Zen AI usage limits.");

            var tenant = await _db.Tenants.FirstOrDefaultAsync(t => t.Id == tenantId, ct)
                ?? throw new KeyNotFoundException("Company tenant not found.");

            if (payload.TryGetProperty("companyMonthlyQuota", out var cqEl) && cqEl.ValueKind == JsonValueKind.Number && cqEl.TryGetInt32(out int nextQuota))
            {
                tenant.AiMonthlyQuota = Math.Clamp(nextQuota, 0, 100000);
            }

            var settingsEntity = await _db.TenantSettings.FirstOrDefaultAsync(s => s.TenantId == tenantId, ct);
            if (settingsEntity == null)
            {
                await _branding.EnsureDefaultSettingsAsync(tenantId, tenant.CompanyName, tenant.CountryCode);
                settingsEntity = await _db.TenantSettings.FirstOrDefaultAsync(s => s.TenantId == tenantId, ct);
            }

            TenantWorkflowRulesDto rules = new();
            if (settingsEntity != null && !string.IsNullOrWhiteSpace(settingsEntity.WorkflowRulesJson))
            {
                try
                {
                    rules = JsonSerializer.Deserialize<TenantWorkflowRulesDto>(
                        settingsEntity.WorkflowRulesJson,
                        new JsonSerializerOptions { PropertyNameCaseInsensitive = true }) ?? new TenantWorkflowRulesDto();
                }
                catch { }
            }

            var gov = rules.AiGovernance ?? new TenantAiGovernanceDto();
            if (payload.TryGetProperty("salesmanMonthlyLimit", out var slEl) && slEl.ValueKind == JsonValueKind.Number && slEl.TryGetInt32(out int sl))
                gov.SalesmanMonthlyLimit = Math.Clamp(sl, 0, 50000);
            if (payload.TryGetProperty("estimationMonthlyLimit", out var elEl) && elEl.ValueKind == JsonValueKind.Number && elEl.TryGetInt32(out int est))
                gov.EstimationMonthlyLimit = Math.Clamp(est, 0, 50000);
            if (payload.TryGetProperty("otherStaffMonthlyLimit", out var olEl) && olEl.ValueKind == JsonValueKind.Number && olEl.TryGetInt32(out int oth))
                gov.OtherStaffMonthlyLimit = Math.Clamp(oth, 0, 50000);
            if (payload.TryGetProperty("aiEnabled", out var enEl) && (enEl.ValueKind == JsonValueKind.True || enEl.ValueKind == JsonValueKind.False))
                gov.AiEnabled = enEl.GetBoolean();

            rules.AiGovernance = gov;
            if (settingsEntity != null)
            {
                settingsEntity.WorkflowRulesJson = JsonSerializer.Serialize(rules);
            }

            _db.AuditLogs.Add(new AuditLog
            {
                TenantId = tenantId,
                EntityName = "ZenAiGovernance",
                EntityId = tenantId,
                Action = "Updated",
                UserId = userId,
                Details = $"CEO updated AI monthly limits (Company={tenant.AiMonthlyQuota}, Salesman={gov.SalesmanMonthlyLimit}, Estimation={gov.EstimationMonthlyLimit}, Staff={gov.OtherStaffMonthlyLimit}, Enabled={gov.AiEnabled})",
                Timestamp = DateTime.UtcNow
            });

            await _db.SaveChangesAsync(ct);
            _branding.InvalidateCache(tenantId);

            return new
            {
                id = tenantId,
                number = $"{tenant.AiMonthlyQuota}/mo",
                title = "Zen AI Governance Limits",
                path = "/dashboard"
            };
        }

        public static string DescribeToolCall(string toolName) => toolName switch
        {
            "get_company_overview" => "Loaded role-scoped workspace snapshot",
            "search_products_catalog" => "Searched product catalog",
            "search_quotations_and_history" => "Searched quotations & historical item prices",
            "query_arfs" => "Queried Amount Request Forms (ARFs)",
            "query_expenses" => "Queried expense records",
            "query_customers_and_sites" => "Queried CRM customers & sites",
            "query_work_orders" => "Queried service work orders",
            "query_inventory_and_store" => "Queried warehouse inventory & store tools",
            "query_sales_invoices" => "Checked tax sales invoices",
            "query_sales_leads_and_boqs" => "Queried sales leads & BOQ submittals",
            "query_procurement_and_pos" => "Queried procurement requisitions & purchase orders",
            "query_cheques_and_treasury" => "Checked cheque ledger & treasury balances",
            "propose_create_customer" => "Prepared new customer proposal",
            "propose_create_arf" => "Prepared Amount Request Form proposal",
            "propose_create_work_order" => "Prepared work order dispatch proposal",
            "propose_create_draft_quotation" => "Prepared draft quotation proposal",
            "propose_update_ai_quota" => "Prepared Zen AI monthly limit update",
            _ => $"Executed {toolName}"
        };

        public static AiActionProposalDto MapProposalToDto(AiActionProposal p)
        {
            JsonElement? payloadEl = null;
            if (!string.IsNullOrWhiteSpace(p.PayloadJson))
            {
                try { payloadEl = JsonSerializer.Deserialize<JsonElement>(p.PayloadJson); } catch { }
            }

            JsonElement? resultEl = null;
            if (!string.IsNullOrWhiteSpace(p.ResultJson))
            {
                try { resultEl = JsonSerializer.Deserialize<JsonElement>(p.ResultJson); } catch { }
            }

            return new AiActionProposalDto
            {
                Id = p.Id,
                ConversationId = p.ConversationId,
                ActionType = p.ActionType,
                Summary = p.Summary,
                PayloadJson = p.PayloadJson,
                Payload = payloadEl,
                Status = p.Status,
                ResultJson = p.ResultJson,
                Result = resultEl,
                CreatedAt = p.CreatedAt,
                ExecutedAt = p.ExecutedAt
            };
        }

        // ── TOOL SCHEMAS FOR GEMINI & OPENAI ─────────────────────────────────────

        private static readonly (string Name, string Description, object Parameters)[] ToolSpecs =
        {
            (
                "get_company_overview",
                "Returns company branding, default currency, tax percentages, and executive counts of customers, sites, products, quotations, pending ARFs, pending expenses, and open work orders.",
                new { type = "object", properties = new { } }
            ),
            (
                "search_products_catalog",
                "Searches the company's product catalog by name, item code, brand, or description.",
                new
                {
                    type = "object",
                    properties = new
                    {
                        query = new { type = "string", description = "Search keyword or part code" },
                        limit = new { type = "integer", description = "Max results (default 10)" }
                    }
                }
            ),
            (
                "search_quotations_and_history",
                "Searches company quotations and historical line-item unit prices.",
                new
                {
                    type = "object",
                    properties = new
                    {
                        query = new { type = "string", description = "Item description, quote number, or headline keyword" },
                        customerName = new { type = "string", description = "Optional customer company name filter" },
                        status = new { type = "string", description = "Optional quotation status (Draft, PendingApproval, Approved, Rejected)" },
                        limit = new { type = "integer", description = "Max results (default 10)" }
                    }
                }
            ),
            (
                "query_arfs",
                "Searches Amount Request Forms (ARFs / cash advances) visible to the current user.",
                new
                {
                    type = "object",
                    properties = new
                    {
                        query = new { type = "string", description = "ARF number, employee name, site, or purpose" },
                        status = new { type = "string", description = "Optional status filter (e.g. pending, released)" },
                        limit = new { type = "integer", description = "Max results (default 10)" }
                    }
                }
            ),
            (
                "query_expenses",
                "Searches Expense submissions visible to the current user.",
                new
                {
                    type = "object",
                    properties = new
                    {
                        status = new { type = "string", description = "Optional status filter (Pending, Accepted, Rejected)" },
                        limit = new { type = "integer", description = "Max results (default 10)" }
                    }
                }
            ),
            (
                "query_customers_and_sites",
                "Searches the company's CRM customers and project sites.",
                new
                {
                    type = "object",
                    properties = new
                    {
                        query = new { type = "string", description = "Customer name, city, or site name" },
                        limit = new { type = "integer", description = "Max results (default 10)" }
                    }
                }
            ),
            (
                "query_work_orders",
                "Searches service & maintenance work orders visible to the current user.",
                new
                {
                    type = "object",
                    properties = new
                    {
                        query = new { type = "string", description = "Job number or description keyword" },
                        status = new { type = "string", description = "Optional status (Created, InProgress, Completed, Approved)" },
                        limit = new { type = "integer", description = "Max results (default 10)" }
                    }
                }
            ),
            (
                "query_inventory_and_store",
                "Queries warehouse inventory stock and store tools.",
                new
                {
                    type = "object",
                    properties = new
                    {
                        query = new { type = "string", description = "Product or tool keyword" },
                        lowStockOnly = new { type = "boolean", description = "If true, only return low-stock items" }
                    }
                }
            ),
            (
                "query_sales_invoices",
                "Searches tax sales invoices (requires CEO role or supply_quotations.access capability).",
                new
                {
                    type = "object",
                    properties = new
                    {
                        query = new { type = "string", description = "Invoice number, customer name, or PO reference" },
                        limit = new { type = "integer", description = "Max results (default 10)" }
                    }
                }
            ),
            (
                "propose_create_customer",
                "Creates a pending confirmation proposal to add a new CRM customer.",
                new
                {
                    type = "object",
                    properties = new
                    {
                        companyName = new { type = "string", description = "Customer company name" },
                        contactPerson = new { type = "string", description = "Contact person full name" },
                        email = new { type = "string", description = "Contact email" },
                        phone = new { type = "string", description = "Contact phone" },
                        city = new { type = "string", description = "City" },
                        address = new { type = "string", description = "Street address" }
                    },
                    required = new[] { "companyName" }
                }
            ),
            (
                "propose_create_arf",
                "Creates a pending confirmation proposal to submit an Amount Request Form (ARF) for the current user.",
                new
                {
                    type = "object",
                    properties = new
                    {
                        purposeOfAdvance = new { type = "string", description = "Reason / purpose of advance" },
                        advanceRequested = new { type = "number", description = "Amount requested in company currency" },
                        siteId = new { type = "integer", description = "Optional site ID" }
                    },
                    required = new[] { "purposeOfAdvance", "advanceRequested" }
                }
            ),
            (
                "propose_create_work_order",
                "Creates a pending confirmation proposal to schedule a new work order.",
                new
                {
                    type = "object",
                    properties = new
                    {
                        customerId = new { type = "integer", description = "Customer ID" },
                        siteId = new { type = "integer", description = "Optional site ID" },
                        description = new { type = "string", description = "Scope / description of work" },
                        scheduledDate = new { type = "string", description = "Optional ISO-8601 date" }
                    },
                    required = new[] { "description" }
                }
            ),
            (
                "propose_create_draft_quotation",
                "Creates a pending confirmation proposal to generate a draft quotation using the exact Custom Quotation workflow (automatically prices Local & Imported items from the product catalog even when ZERO customer history or past quotations exist, applies standard company GST/taxes, and flags any missing items not in the database for manual pricing).",
                new
                {
                    type = "object",
                    properties = new
                    {
                        customerId = new { type = "integer", description = "Optional existing Customer ID" },
                        customerName = new { type = "string", description = "Optional customer or company name (auto-created if new, or omitted for walk-in draft)" },
                        siteId = new { type = "integer", description = "Optional site ID" },
                        projectCode = new { type = "string", description = "Optional project code suffix (default FPS)" },
                        quoteHeadline = new { type = "string", description = "Optional quotation subject / headline (leave empty to auto-generate per Supply mode)" },
                        items = new
                        {
                            type = "array",
                            items = new
                            {
                                type = "object",
                                properties = new
                                {
                                    description = new { type = "string", description = "Item name, model/part number, or BOQ description" },
                                    quantity = new { type = "integer", description = "Quantity (default 1)" },
                                    unitPrice = new { type = "number", description = "ONLY set if the user explicitly typed a manual custom price; otherwise OMIT so the system calculates the exact Local/Imported catalog price or highlights missing items" },
                                    productId = new { type = "integer", description = "Optional catalog Product ID if found via search_products_catalog" },
                                    itemType = new { type = "string", description = "Optional Imported or Local hint" },
                                    unit = new { type = "string", description = "Unit of measure (default Nos)" },
                                    referenceNumber = new { type = "string", description = "Optional BOQ serial/reference number" }
                                },
                                required = new[] { "description", "quantity" }
                            }
                        }
                    },
                    required = new[] { "items" }
                }
            ),
            (
                "query_sales_leads_and_boqs",
                "Searches sales leads, client visits, and BOQ/drawing submittals visible to the current user.",
                new
                {
                    type = "object",
                    properties = new
                    {
                        query = new { type = "string", description = "Lead number, customer name, site, or note keyword" },
                        status = new { type = "string", description = "Optional status filter (e.g. New, InProgress, Closed, pending_quotation)" },
                        limit = new { type = "integer", description = "Max results (default 10)" }
                    }
                }
            ),
            (
                "query_procurement_and_pos",
                "Searches procurement requisitions and vendor purchase orders (CEO, Director, Procurement, or Accounts Head only).",
                new
                {
                    type = "object",
                    properties = new
                    {
                        query = new { type = "string", description = "Procurement number, PO number, vendor, or status keyword" },
                        limit = new { type = "integer", description = "Max results (default 10)" }
                    }
                }
            ),
            (
                "query_cheques_and_treasury",
                "Searches company cheques, disbursed ARF payments, and remaining cheque balances (CEO, Director, or Accounts only).",
                new
                {
                    type = "object",
                    properties = new
                    {
                        query = new { type = "string", description = "Cheque number, bank name, or account title" },
                        limit = new { type = "integer", description = "Max results (default 10)" }
                    }
                }
            ),
            (
                "propose_update_ai_quota",
                "Creates a confirmation proposal to update monthly Zen AI usage limits for the company and staff roles (CEO only).",
                new
                {
                    type = "object",
                    properties = new
                    {
                        companyMonthlyQuota = new { type = "integer", description = "Total company monthly AI request limit" },
                        salesmanMonthlyLimit = new { type = "integer", description = "Monthly AI request limit per Salesman" },
                        estimationMonthlyLimit = new { type = "integer", description = "Monthly AI request limit per Estimation/Engineer user" },
                        otherStaffMonthlyLimit = new { type = "integer", description = "Monthly AI request limit per other staff member" },
                        aiEnabled = new { type = "boolean", description = "Set false to pause AI or true to enable AI" }
                    }
                }
            )
        };

        private bool IsToolDeclaredForCurrentUserSync(string toolName) => toolName switch
        {
            "get_company_overview" => true,
            "search_products_catalog" => true,
            "query_arfs" => true,
            "query_expenses" => true,
            "propose_create_arf" => true,
            "search_quotations_and_history" => CanAccessQuotationsModuleSync(),
            "query_customers_and_sites" => CanAccessCustomersToolSync(),
            "query_work_orders" => CanAccessWorkOrdersToolSync(),
            "query_inventory_and_store" => CanAccessInventoryToolSync(),
            "query_sales_invoices" => CanViewSalesInvoicesSync(),
            "query_sales_leads_and_boqs" => CanViewSalesLeadsSync(),
            "query_procurement_and_pos" => CanViewProcurementSync(),
            "query_cheques_and_treasury" => CanViewChequesAndTreasurySync(),
            "propose_create_customer" => CanCreateCustomerSync(),
            "propose_create_work_order" => CanCreateWorkOrderSync(),
            "propose_create_draft_quotation" => CanCreateQuotationsSync(),
            "propose_update_ai_quota" => IsCeoSync(),
            _ => false
        };

        public IReadOnlyList<object> GetGeminiToolDeclarations() =>
            ToolSpecs
                .Where(t => IsToolDeclaredForCurrentUserSync(t.Name))
                .Select(t => (object)new
                {
                    name = t.Name,
                    description = t.Description,
                    parameters = t.Parameters
                }).ToList();

        public IReadOnlyList<object> GetOpenAiToolDefinitions() =>
            ToolSpecs
                .Where(t => IsToolDeclaredForCurrentUserSync(t.Name))
                .Select(t => (object)new
                {
                    type = "function",
                    function = new
                    {
                        name = t.Name,
                        description = t.Description,
                        parameters = t.Parameters
                    }
                }).ToList();

        // ── JSON HELPERS ─────────────────────────────────────────────────────────

        private static int ClampLimit(int limit) => Math.Clamp(limit <= 0 ? 10 : limit, 1, 25);

        private static string Truncate(string s, int maxLen) =>
            string.IsNullOrEmpty(s) || s.Length <= maxLen ? s : s.Substring(0, maxLen);

        private static string GetStr(JsonElement obj, string prop)
        {
            if (obj.ValueKind != JsonValueKind.Object) return string.Empty;
            foreach (var p in obj.EnumerateObject())
            {
                if (string.Equals(p.Name, prop, StringComparison.OrdinalIgnoreCase))
                {
                    return p.Value.ValueKind switch
                    {
                        JsonValueKind.String => p.Value.GetString() ?? string.Empty,
                        JsonValueKind.Number => p.Value.GetRawText(),
                        _ => string.Empty
                    };
                }
            }
            return string.Empty;
        }

        private static int GetInt(JsonElement obj, string prop, int fallback)
        {
            if (obj.ValueKind != JsonValueKind.Object) return fallback;
            foreach (var p in obj.EnumerateObject())
            {
                if (string.Equals(p.Name, prop, StringComparison.OrdinalIgnoreCase))
                {
                    if (p.Value.ValueKind == JsonValueKind.Number && p.Value.TryGetInt32(out var i))
                        return i;
                    if (p.Value.ValueKind == JsonValueKind.String && int.TryParse(p.Value.GetString(), out var si))
                        return si;
                }
            }
            return fallback;
        }

        private static int? GetNullableInt(JsonElement obj, string prop)
        {
            if (obj.ValueKind != JsonValueKind.Object) return null;
            foreach (var p in obj.EnumerateObject())
            {
                if (string.Equals(p.Name, prop, StringComparison.OrdinalIgnoreCase))
                {
                    if (p.Value.ValueKind == JsonValueKind.Number && p.Value.TryGetInt32(out var i) && i > 0)
                        return i;
                    if (p.Value.ValueKind == JsonValueKind.String && int.TryParse(p.Value.GetString(), out var si) && si > 0)
                        return si;
                }
            }
            return null;
        }

        private static decimal GetDec(JsonElement obj, string prop)
        {
            if (obj.ValueKind != JsonValueKind.Object) return 0m;
            foreach (var p in obj.EnumerateObject())
            {
                if (string.Equals(p.Name, prop, StringComparison.OrdinalIgnoreCase))
                {
                    if (p.Value.ValueKind == JsonValueKind.Number && p.Value.TryGetDecimal(out var d))
                        return d;
                    if (p.Value.ValueKind == JsonValueKind.String &&
                        decimal.TryParse(p.Value.GetString(), NumberStyles.Any, CultureInfo.InvariantCulture, out var sd))
                        return sd;
                }
            }
            return 0m;
        }

        private static bool GetBool(JsonElement obj, string prop)
        {
            if (obj.ValueKind != JsonValueKind.Object) return false;
            foreach (var p in obj.EnumerateObject())
            {
                if (string.Equals(p.Name, prop, StringComparison.OrdinalIgnoreCase))
                {
                    if (p.Value.ValueKind == JsonValueKind.True) return true;
                    if (p.Value.ValueKind == JsonValueKind.String && bool.TryParse(p.Value.GetString(), out var b)) return b;
                }
            }
            return false;
        }
    }
}
