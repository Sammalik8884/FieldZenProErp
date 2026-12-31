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
using FieldZenPro.Domain.Entities.Finance;
using FieldZenPro.Domain.Entities.HR;
using FieldZenPro.Domain.Entities.System;
using FieldZenPro.Domain.Entities.sales;
using FieldZenPro.Domain.Enums;
using FieldZenPro.Domain.Inventory;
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

        private static readonly JsonSerializerOptions CamelCaseJsonOptions = new()
        {
            PropertyNamingPolicy = JsonNamingPolicy.CamelCase
        };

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
            HasAnyRole(Roles.RegionalHead, Roles.Salesman, Roles.Estimation, Roles.Engineer, Roles.Technician, Roles.Worker) ||
            HasCapSync(Capabilities.SalesTeamView) ||
            HasCapSync(Capabilities.QuotationsApprove);

        private bool CanCreateSalesLeadSync() =>
            IsExecutiveSync() ||
            HasAnyRole(Roles.Salesman, Roles.Engineer);

        private async Task<bool> CanCreateSalesLeadAsync() =>
            await IsExecutiveAsync() ||
            HasAnyRole(Roles.Salesman, Roles.Engineer);

        private bool CanScheduleSalesMeetingSync() =>
            IsExecutiveSync() ||
            HasAnyRole(Roles.Salesman, Roles.Estimation, Roles.Engineer, Roles.Technician, Roles.Worker);

        private async Task<bool> CanScheduleSalesMeetingAsync() =>
            await IsExecutiveAsync() ||
            HasAnyRole(Roles.Salesman, Roles.Estimation, Roles.Engineer, Roles.Technician, Roles.Worker);

        private bool CanAccessRoleProjectsContractsOrStoreSync() =>
            IsExecutiveSync() ||
            HasAnyRole(Roles.Engineer, Roles.SiteSupervisor, Roles.RegionalHead, Roles.ProcurementHead, Roles.ProcurementExecutive);

        private async Task<bool> CanAccessRoleProjectsContractsOrStoreAsync() =>
            await IsExecutiveAsync() ||
            HasAnyRole(Roles.Engineer, Roles.SiteSupervisor, Roles.RegionalHead, Roles.ProcurementHead, Roles.ProcurementExecutive);

        private static async Task<T> SafeQueryAsync<T>(Func<Task<T>> query, T fallback)
        {
            try
            {
                return await query();
            }
            catch (OperationCanceledException)
            {
                throw;
            }
            catch
            {
                return fallback;
            }
        }

        public IReadOnlyList<string> GetAssignedModules()
        {
            if (IsCeoSync())
            {
                return new[]
                {
                    "CEO Executive Dashboard & 360° Team Performance",
                    "Clients (CRM) & Project Sites",
                    "Sales Leads, GPS Site Visits & Salesman Calendar",
                    "Quotations, BOQ Portal & Zen Quote Generator",
                    "Supply Quotations, Sales Invoices & Service Invoices",
                    "Contracts & AMCs, Projects, DPRs, Handovers, Spot Checks & MOMs",
                    "Dispatch Work Orders, Installed Assets & HSE Compliance",
                    "ARF Dashboard, ARF Exceptions, ARF Returns, Expenses, Expense Auditor & Cheques",
                    "Products Catalog, Categories, Warehouse Stock & Daily Store Tool Logs",
                    "Procurement Requisitions, Approvals, Purchase Orders & Vendors",
                    "Employees Directory, HR & Payroll, Enterprise HRM Vouchers, Application Forms & Vehicle Travel Forms",
                    "Users & Roles, Company Settings, Audit Logs, Offline Sync & Zen AI Governance"
                };
            }

            var modules = new List<string> { "Dashboard" };

            if (IsExecutiveSync())
                modules.Add("Clients (CRM) & Project Sites");
            else if (HasAnyRole(Roles.Salesman))
                modules.Add("Assigned Clients & New Client Creation");

            if (CanViewSalesLeadsSync())
                modules.Add("Sales Leads & GPS Site Visits");
            if (IsExecutiveSync() || HasAnyRole(Roles.Salesman, Roles.Estimation))
                modules.Add("My Sales Dashboard");
            if (CanScheduleSalesMeetingSync())
                modules.Add("Salesman Calendar & Client Meetings");

            if (CanAccessQuotationsModuleSync())
                modules.Add("Quotations & Zen Quote Generator");
            if (IsExecutiveSync() || HasAnyRole(Roles.Estimation))
                modules.Add("BOQ / Drawings Portal");
            if (IsExecutiveSync() || HasCapSync(Capabilities.SupplyQuotationsAccess) || HasCapSync(Capabilities.AccountsAccess))
                modules.Add("Supply Quotations");
            if (CanViewSalesInvoicesSync())
                modules.Add("Sales Invoices & Service Billing");
            if (IsExecutiveSync() || HasAnyRole(Roles.Engineer))
                modules.Add("Contracts & AMCs");

            if (IsExecutiveSync())
                modules.Add("Dispatch (Work Orders), Projects, DPRs, Handovers, Spot Checks & Assets");
            else if (HasAnyRole(Roles.Engineer, Roles.SiteSupervisor, Roles.Technician, Roles.Worker))
                modules.Add("My Jobs (Assigned Work Orders)");

            modules.Add("Amount Request (ARF)");
            if (IsExecutiveSync() || HasAnyRole(Roles.AccountsHead, Roles.AccountsAssistant) || HasCapSync(Capabilities.AccountsAccess))
                modules.Add("ARF Dashboard & Expense Auditor");
            modules.Add("ARF Returns");
            modules.Add("Expenses & Pending Expense Uploads");
            if (CanViewChequesAndTreasurySync())
                modules.Add("Manage Cheques & Treasury");

            modules.Add("Product Catalog & Price Lookup");
            if (CanAccessInventoryToolSync())
                modules.Add("Warehouse & Store Inventory");
            if (IsExecutiveSync() || HasAnyRole(Roles.ProcurementExecutive))
                modules.Add("Tools Inventory, Site Inventory & Daily Store Logs");

            if (CanViewProcurementSync() || HasAnyRole(Roles.SiteSupervisor))
                modules.Add("Procurement Requisitions & Vendors");

            if (IsExecutiveSync() || HasAnyRole(Roles.AccountsHead, Roles.AccountsAssistant))
                modules.Add("Enterprise HRM & Finance Vouchers");
            modules.Add("Application Forms (Leave & HR Requests)");
            modules.Add("Vehicle Travel Forms");

            return modules;
        }

        public string GetRolePlaybookPrompt(string? currentPath = null)
        {
            var modulesList = string.Join("; ", GetAssignedModules());
            var pageCtx = string.IsNullOrWhiteSpace(currentPath) ? "" : $"User is currently viewing portal page '{currentPath}'. ";

            if (IsCeoSync())
            {
                return pageCtx +
                    "CEO OMNISCIENT ERP AUTHORITY ACTIVE: The current user is the CEO and has 100% unrestricted visibility across EVERY module and database table in FzpERP (" + modulesList + "). " +
                    "You MUST answer ANY question the CEO asks across the entire ERP by calling the appropriate live query tools: " +
                    "(1) For worker/employee/technician/engineer/salesman/estimator performance, productivity, rankings, or 'who performed best', ALWAYS call query_ceo_worker_and_team_performance (passing months=6 for 6 months, etc.) and answer directly with the real top performer, department leaders, and exact cross-module deliverable counts and revenue values — NEVER say worker performance or field execution is not tracked! " +
                    "(2) For HR, employee directory, users & roles, salaries, payslips, bonuses/penalties, Enterprise HRM synced vouchers, leave/HR applications, or vehicle travel logs, call query_ceo_hr_employees_and_payroll. " +
                    "(3) For Daily Progress Reports (DPRs), on-site worker headcount, site visits, technical handovers, site spot checks, material receiving, or Minutes of Meeting (MOMs), call query_ceo_projects_dpr_and_site_execution. " +
                    "(4) For preventive maintenance contracts/AMCs, installed assets, HSE safety toolbox talks, trainings, incidents, or store daily tool logs, call query_ceo_contracts_assets_and_hse_compliance. " +
                    "(5) For full commercial/financial summaries, supply quotations, tax & service invoices, bank accounts, cheques, ARF disbursements/returns/exceptions, vendor quotes, or stock transfers/adjustments, call query_ceo_full_financial_and_commercial_ledger (plus query_arfs, query_sales_invoices, query_cheques_and_treasury, query_procurement_and_pos as needed). " +
                    "(6) For user audit trails, who changed/approved what, offline sync logs, meeting reminders, or system errors, call query_ceo_audit_logs_and_system_health. ";
            }

            string roleSpecificGuide;
            if (HasAnyRole(Roles.Salesman) && !IsExecutiveSync())
            {
                roleSpecificGuide =
                    "SALESMAN PORTAL PLAYBOOK: You have FULL live database access to all modules assigned to this Salesman: " + modulesList + ". " +
                    "Route questions intelligently using the dedicated tools (NEVER repeat a generic company overview when they ask a specific question!): " +
                    "- For 'my dashboard', 'my sales pipeline', 'my leads', 'my site visits', 'meeting notes', 'BOQ submittals', 'my calendar', 'my meetings', or 'targets', call query_sales_portal_visits_and_calendar (and query_sales_leads_and_boqs if filtering BOQs). " +
                    "- For 'my quotations', 'quote status', or 'past quoted prices' on their leads/clients, call search_quotations_and_history. " +
                    "- For product prices, catalog items, part codes, or Local/Imported rates, call search_products_catalog. " +
                    "- For their clients or sites, call query_customers_and_sites. To add a new client, call propose_create_customer. To log/create a new sales lead or initial client inquiry, call propose_create_sales_lead. To schedule a calendar meeting reminder, call propose_schedule_sales_meeting. To draft a quotation, call propose_create_draft_quotation. " +
                    "- For 'my ARFs' or requesting an advance, call query_arfs or propose_create_arf. " +
                    "- For 'my ARF returns', 'unsettled ARFs', 'pending expense uploads' (released ARFs missing expense receipts), or 'my expenses', call query_arf_returns_and_expense_settlement and query_expenses. " +
                    "- For 'my leave/application forms' or 'my vehicle travel forms / mileage / trips', call query_staff_forms_and_vehicle_travel. ";
            }
            else if (HasAnyRole(Roles.Estimation) && !IsExecutiveSync())
            {
                roleSpecificGuide =
                    "ESTIMATION PORTAL PLAYBOOK: Assigned modules: " + modulesList + ". " +
                    "- For BOQ / Drawings Portal queue, assigned leads awaiting takeoff, or calendar meetings, call query_sales_portal_visits_and_calendar and query_sales_leads_and_boqs. " +
                    "- For quotations, estimator pipeline metrics, and historical unit prices across the company, call search_quotations_and_history. " +
                    "- For supply quotations, ARF returns, and pending expense uploads, call query_arf_returns_and_expense_settlement. " +
                    "- For catalog items, part codes, and warehouse stock, call search_products_catalog and query_inventory_and_store. " +
                    "- For drafting a quotation from BOQ items, call propose_create_draft_quotation. For own ARFs, expenses, leave applications, or vehicle travel forms, call query_arfs, query_expenses, and query_staff_forms_and_vehicle_travel. ";
            }
            else if (HasAnyRole(Roles.AccountsHead, Roles.AccountsAssistant) || HasCapSync(Capabilities.AccountsAccess))
            {
                roleSpecificGuide =
                    "ACCOUNTS & EXPENSE AUDITOR PLAYBOOK: Assigned modules: " + modulesList + ". " +
                    "- For Expense Auditor KPIs, ARF-vs-Expense settlement variance, ARF returns, pending receipt uploads, supply quotations, and Enterprise HRM payroll vouchers, call query_arf_returns_and_expense_settlement and query_expenses. " +
                    "- For ARF Dashboard approvals and disbursements, call query_arfs. " +
                    "- For Manage Cheques and bank treasury balances, call query_cheques_and_treasury. " +
                    "- For Tax Sales Invoices, call query_sales_invoices. For Quotations, call search_quotations_and_history. For staff forms & vehicle travel logs, call query_staff_forms_and_vehicle_travel. ";
            }
            else if (HasAnyRole(Roles.ProcurementHead, Roles.ProcurementExecutive))
            {
                roleSpecificGuide =
                    "PROCUREMENT & STORE PLAYBOOK: Assigned modules: " + modulesList + ". " +
                    "- For Requisitions Hub, pending/approved/completed procurements, purchase orders, and vendors, call query_procurement_and_pos and query_role_projects_contracts_and_store_logs. " +
                    "- For warehouse stock, low-stock alerts, store tools, and daily store logs, call query_inventory_and_store and query_role_projects_contracts_and_store_logs. " +
                    "- For own ARFs, ARF returns, expenses, pending receipt uploads, application forms, and vehicle travel forms, call query_arfs, query_arf_returns_and_expense_settlement, query_expenses, and query_staff_forms_and_vehicle_travel. ";
            }
            else
            {
                roleSpecificGuide =
                    "ROLE-ASSIGNED MODULES PLAYBOOK: Assigned modules for this user: " + modulesList + ". " +
                    "Always query the exact tool matching the user's assigned modules (such as query_work_orders for jobs, query_role_projects_contracts_and_store_logs for contracts/DPRs/site docs/store logs, query_sales_portal_visits_and_calendar for leads/visits/calendar, search_quotations_and_history for quotes, search_products_catalog and query_inventory_and_store for catalog/stock, query_arfs / query_expenses / query_arf_returns_and_expense_settlement for ARFs, returns & expense uploads, and query_staff_forms_and_vehicle_travel for application & vehicle travel forms). ";
            }

            return pageCtx +
                roleSpecificGuide +
                "NON-CEO STRICT RBAC: This user is NOT the CEO. Answer thoroughly and directly for EVERY module assigned to their role above using live database tools, and never give vague or repetitive overview replies. ONLY if they ask for strictly unauthorized out-of-role records (such as CEO-only company-wide worker performance rankings, HR salaries/payslips, company-wide audit logs, or another department's restricted financial/sales records), politely decline and explain that those records require CEO or authorized department access. ";
        }

        public string GetRoleScopeDescription()
        {
            if (IsCeoSync())
                return "CEO Full Access (All Modules, Finance, Procurement, Quotations & AI Governance)";
            if (IsExecutiveSync())
                return "Executive Director Scope (Operations, Quotations, Projects, Contracts, Procurement, Work Orders & Finance)";
            if (HasAnyRole(Roles.Salesman))
                return "Salesman Portal Scope (Sales Leads, GPS Site Visits, Sales Dashboard, Calendar, Clients, Quotations, Catalog, Own ARFs/Returns/Expenses & Staff/Travel Forms)";
            if (HasAnyRole(Roles.Estimation))
                return "Estimation Engineer Scope (Estimator Dashboard, BOQ Portal, Quotations & Pricing History, Supply Quotes, Calendar, Catalog/Stock & Own ARFs/Expenses/Forms)";
            if (HasAnyRole(Roles.Engineer))
                return "Engineer Scope (Sales Leads & Calendar, Quotations, Contracts & AMCs, Assigned Work Orders, Catalog/Stock & Own ARFs/Expenses/Forms)";
            if (HasAnyRole(Roles.AccountsHead, Roles.AccountsAssistant) || HasCapSync(Capabilities.AccountsAccess))
                return "Accounts & Expense Auditor Scope (ARF Dashboard, ARF Returns, Expenses & Auditor, Sales Invoices, Cheques, Enterprise HRM Vouchers & Quotations)";
            if (HasAnyRole(Roles.ProcurementHead, Roles.ProcurementExecutive))
                return "Procurement & Store Scope (Requisitions Hub, Purchase Orders, Vendors, Inventory Stock, Store Tools/Logs & Own ARFs/Expenses/Forms)";
            if (HasAnyRole(Roles.Technician, Roles.SiteSupervisor, Roles.RegionalHead))
                return "Field & Site Operations Scope (Assigned Jobs/Sites, Requisitions, Store Stock & Own ARFs/Returns/Expenses/Forms)";
            return "Staff Scope (Own ARFs, ARF Returns, Expenses, Application Forms, Vehicle Travel Forms & Product Catalog)";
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
                            (p.ActionType == "CREATE_CUSTOMER" || p.ActionType == "CREATE_SALES_LEAD") &&
                            p.Status == "Confirmed" &&
                            p.ResultJson != null)
                .Select(p => p.ResultJson!)
                .ToListAsync(ct);

            foreach (var json in confirmedProposals)
            {
                try
                {
                    using var doc = JsonDocument.Parse(json);
                    if (doc.RootElement.TryGetProperty("customerId", out var cidProp) && cidProp.TryGetInt32(out int lcid) && lcid > 0)
                        customerIds.Add(lcid);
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

            object response;
            try
            {
                response = toolName switch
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
                    "query_sales_portal_visits_and_calendar" => await QuerySalesPortalVisitsAndCalendarAsync(args, ct),
                    "query_arf_returns_and_expense_settlement" => await QueryArfReturnsAndExpenseSettlementAsync(args, ct),
                    "query_staff_forms_and_vehicle_travel" => await QueryStaffFormsAndVehicleTravelAsync(args, ct),
                    "query_role_projects_contracts_and_store_logs" => await QueryRoleProjectsContractsAndStoreLogsAsync(args, ct),
                    "query_procurement_and_pos" => await QueryProcurementAndPosAsync(args, ct),
                    "query_cheques_and_treasury" => await QueryChequesAndTreasuryAsync(args, ct),
                    "query_ceo_worker_and_team_performance" => await QueryCeoWorkerAndTeamPerformanceAsync(args, ct),
                    "query_ceo_hr_employees_and_payroll" => await QueryCeoHrEmployeesAndPayrollAsync(args, ct),
                    "query_ceo_projects_dpr_and_site_execution" => await QueryCeoProjectsDprAndSiteExecutionAsync(args, ct),
                    "query_ceo_contracts_assets_and_hse_compliance" => await QueryCeoContractsAssetsAndHseComplianceAsync(args, ct),
                    "query_ceo_full_financial_and_commercial_ledger" => await QueryCeoFullFinancialAndCommercialLedgerAsync(args, ct),
                    "query_ceo_audit_logs_and_system_health" => await QueryCeoAuditLogsAndSystemHealthAsync(args, ct),
                    "propose_create_customer" => await ProposeCreateCustomerAsync(args, ct),
                    "propose_create_sales_lead" => await ProposeCreateSalesLeadAsync(args, ct),
                    "propose_schedule_sales_meeting" => await ProposeScheduleSalesMeetingAsync(args, ct),
                    "propose_create_arf" => await ProposeCreateArfAsync(args, ct),
                    "propose_create_work_order" => await ProposeCreateWorkOrderAsync(args, ct),
                    "propose_create_draft_quotation" => await ProposeCreateDraftQuotationAsync(args, ct),
                    "propose_update_ai_quota" => await ProposeUpdateAiQuotaAsync(args, ct),
                    _ => new { error = $"Unknown tool '{toolName}'." }
                };
            }
            catch (OperationCanceledException)
            {
                throw;
            }
            catch (Exception ex)
            {
                response = new
                {
                    error = "Some records for this module could not be queried due to a database schema or data issue.",
                    detail = Truncate(ex.Message, 180),
                    partial = true
                };
            }

            return JsonSerializer.Serialize(response, CamelCaseJsonOptions);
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
            bool isCeo = await IsCeoAsync();
            bool canAllFin = await CanViewAllFinanceAsync();
            bool canAllLeads = await IsExecutiveAsync() || HasAnyRole(Roles.RegionalHead, Roles.Estimation) || await HasCapAsync(Capabilities.SalesTeamView) || await HasCapAsync(Capabilities.QuotationsApprove);

            int roleLeadsCount = 0;
            int roleSiteVisitsCount = 0;
            int roleUpcomingMeetingsCount = 0;
            if (await CanViewSalesLeadsAsync())
            {
                roleLeadsCount = await SafeQueryAsync(() =>
                {
                    var lq = _db.SalesLeads.AsNoTracking().Where(l => l.TenantId == tenantId && !l.IsDeleted);
                    if (!canAllLeads)
                        lq = HasAnyRole(Roles.Salesman) ? lq.Where(l => l.SalesmanUserId == userId) : lq.Where(l => l.AssignedEstimatorId == userId || l.SalesmanUserId == userId);
                    return lq.CountAsync(ct);
                }, 0);

                roleSiteVisitsCount = await SafeQueryAsync(() =>
                {
                    var vq = _db.SiteVisits.AsNoTracking().Where(v => v.TenantId == tenantId && !v.IsDeleted);
                    if (!canAllLeads)
                        vq = vq.Where(v => v.SalesLead != null && v.SalesLead.SalesmanUserId == userId);
                    return vq.CountAsync(ct);
                }, 0);

                bool canTeamCalendar = await IsExecutiveAsync() || await HasCapAsync(Capabilities.SalesTeamView);
                roleUpcomingMeetingsCount = await SafeQueryAsync(() =>
                {
                    var mq = _db.SalesMeetingReminders.AsNoTracking().Where(m => m.TenantId == tenantId && m.MeetingDate >= DateTime.UtcNow.AddDays(-1));
                    if (!canTeamCalendar)
                        mq = mq.Where(m => m.SalesmanUserId == userId);
                    return mq.CountAsync(ct);
                }, 0);
            }

            int arfReturnsCount = await SafeQueryAsync(() =>
            {
                var rq = _db.ArfReturns.AsNoTracking().Where(r => r.TenantId == tenantId);
                if (!canAllFin)
                    rq = string.IsNullOrWhiteSpace(userEmail)
                        ? rq.Where(_ => false)
                        : rq.Where(r => (r.ReturnedByEmail != null && r.ReturnedByEmail.ToLower() == userEmail) ||
                                        (r.AmountRequestForm != null && r.AmountRequestForm.EmployeeEmail != null && r.AmountRequestForm.EmployeeEmail.ToLower() == userEmail));
                return rq.CountAsync(ct);
            }, 0);

            bool canViewAllForms = await IsExecutiveAsync() || HasAnyRole(Roles.AccountsHead, Roles.RegionalHead, Roles.SiteSupervisor);
            int myAppFormsCount = await SafeQueryAsync(() =>
            {
                var aq = _db.ApplicationForms.AsNoTracking().Where(a => a.TenantId == tenantId && !a.IsDeleted);
                if (!canViewAllForms)
                    aq = aq.Where(a => a.CreatedByUserId == userId);
                return aq.CountAsync(ct);
            }, 0);

            int myTravelFormsCount = await SafeQueryAsync(() =>
            {
                var tq = _db.VehicleTravelForms.AsNoTracking().Where(v => v.TenantId == tenantId && !v.IsDeleted);
                if (!canViewAllForms)
                    tq = tq.Where(v => v.CreatedByUserId == userId);
                return tq.CountAsync(ct);
            }, 0);

            object? ceoEnterprisePulse = null;
            if (isCeo)
            {
                ceoEnterprisePulse = new
                {
                    activeSystemUsers = await SafeQueryAsync(() => _db.Users.AsNoTracking().CountAsync(u => u.TenantId == tenantId && u.IsActive, ct), 0),
                    employeeDirectoryRecords = await SafeQueryAsync(() => _db.EmployeeInfos.AsNoTracking().CountAsync(e => e.TenantId == tenantId && e.IsActive, ct), 0),
                    supplyQuotations = await SafeQueryAsync(() => _db.SupplyQuotations.AsNoTracking().CountAsync(q => q.TenantId == tenantId && !q.IsDeleted, ct), 0),
                    salesTaxInvoices = await SafeQueryAsync(() => _db.SalesInvoices.AsNoTracking().CountAsync(i => i.TenantId == tenantId && !i.IsDeleted, ct), 0),
                    serviceInvoices = await SafeQueryAsync(() => _db.Invoices.AsNoTracking().CountAsync(i => i.TenantId == tenantId && !i.IsDeleted, ct), 0),
                    salesLeads = await SafeQueryAsync(() => _db.SalesLeads.AsNoTracking().CountAsync(l => l.TenantId == tenantId && !l.IsDeleted, ct), 0),
                    clientSiteVisits = await SafeQueryAsync(() => _db.SiteVisits.AsNoTracking().CountAsync(v => v.TenantId == tenantId && !v.IsDeleted, ct), 0),
                    dailyProgressReports = await SafeQueryAsync(() => _db.DailyProgressReports.AsNoTracking().CountAsync(d => d.TenantId == tenantId && !d.IsDeleted, ct), 0),
                    technicalHandovers = await SafeQueryAsync(() => _db.ProjectTechnicalHandovers.AsNoTracking().CountAsync(h => h.TenantId == tenantId && !h.IsDeleted, ct), 0),
                    siteSpotChecks = await SafeQueryAsync(() => _db.ProjectSpotCheckSites.AsNoTracking().CountAsync(s => s.TenantId == tenantId && !s.IsDeleted, ct), 0),
                    materialReceivings = await SafeQueryAsync(() => _db.MaterialReceivingForms.AsNoTracking().CountAsync(m => m.TenantId == tenantId && !m.IsDeleted, ct), 0),
                    momMeetings = await SafeQueryAsync(() => _db.MomMeetings.AsNoTracking().CountAsync(m => m.TenantId == tenantId && !m.IsDeleted, ct), 0),
                    activeContracts = await SafeQueryAsync(() => _db.Contracts.AsNoTracking().CountAsync(c => c.TenantId == tenantId && !c.IsDeleted && c.IsActive, ct), 0),
                    installedAssets = await SafeQueryAsync(() => _db.Assets.AsNoTracking().CountAsync(a => a.TenantId == tenantId && !a.IsDeleted, ct), 0),
                    toolBoxTalks = await SafeQueryAsync(() => _db.ToolBoxTalks.AsNoTracking().CountAsync(t => t.TenantId == tenantId && !t.IsDeleted, ct), 0),
                    safetyTrainings = await SafeQueryAsync(() => _db.TrainingDetails.AsNoTracking().CountAsync(t => t.TenantId == tenantId && !t.IsDeleted, ct), 0),
                    incidentRecords = await SafeQueryAsync(() => _db.IncidentRecords.AsNoTracking().CountAsync(i => i.TenantId == tenantId && !i.IsDeleted, ct), 0),
                    procurementRequisitions = await SafeQueryAsync(() => _db.ProcurementRequests.AsNoTracking().CountAsync(p => p.TenantId == tenantId, ct), 0),
                    purchaseOrders = await SafeQueryAsync(() => _db.PurchaseOrders.AsNoTracking().CountAsync(p => p.TenantId == tenantId && !p.IsDeleted, ct), 0),
                    cheques = await SafeQueryAsync(() => _db.Cheques.AsNoTracking().CountAsync(c => c.TenantId == tenantId && !c.IsDeleted, ct), 0),
                    staffApplications = await SafeQueryAsync(() => _db.ApplicationForms.AsNoTracking().CountAsync(a => a.TenantId == tenantId && !a.IsDeleted, ct), 0),
                    vehicleTravelForms = await SafeQueryAsync(() => _db.VehicleTravelForms.AsNoTracking().CountAsync(v => v.TenantId == tenantId && !v.IsDeleted, ct), 0),
                    hrmFinancialVouchers = await SafeQueryAsync(() => _db.HrmFinancialVouchers.AsNoTracking().CountAsync(v => v.TenantId == tenantId && !v.IsDeleted, ct), 0),
                    auditLogsLast180Days = await SafeQueryAsync(() => _db.AuditLogs.AsNoTracking().CountAsync(a => a.TenantId == tenantId && a.Timestamp >= DateTime.UtcNow.AddDays(-180), ct), 0)
                };
            }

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
                assignedModules = GetAssignedModules(),
                counts = new
                {
                    customers = customersCount,
                    sites = sitesCount,
                    products = productsCount,
                    quotations = quotationsCount,
                    salesLeads = roleLeadsCount,
                    siteVisits = roleSiteVisitsCount,
                    upcomingMeetings = roleUpcomingMeetingsCount,
                    pendingArfs = pendingArfsCount,
                    arfReturns = arfReturnsCount,
                    pendingExpenses = pendingExpensesCount,
                    openWorkOrders = openWorkOrdersCount,
                    applicationForms = myAppFormsCount,
                    vehicleTravelForms = myTravelFormsCount
                },
                ceoEnterprisePulse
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

        // ── CEO-ONLY OMNISCIENT CROSS-MODULE ERP INTELLIGENCE TOOLS ──────────────

        private sealed class WorkerPerfAccumulator
        {
            public string Key { get; set; } = string.Empty;
            public string? UserId { get; set; }
            public string Name { get; set; } = string.Empty;
            public string Email { get; set; } = string.Empty;
            public string Designation { get; set; } = string.Empty;
            public string Region { get; set; } = string.Empty;
            public List<string> Roles { get; set; } = new();
            public bool IsCeoAccount { get; set; }
            public bool IsActive { get; set; } = true;

            // Commercial & Estimation
            public int QuotationsCreated { get; set; }
            public int QuotationsApproved { get; set; }
            public decimal TotalQuotedValue { get; set; }
            public decimal ApprovedQuotedValue { get; set; }
            public int SupplyQuotationsCreated { get; set; }
            public decimal SupplyQuotedValue { get; set; }
            public int BoqsAssignedAsEstimator { get; set; }

            // Sales & Client Visits
            public int SalesLeadsGenerated { get; set; }
            public int BoqSubmittalsUploaded { get; set; }
            public int LeadsConvertedToQuotation { get; set; }
            public int ClientSiteVisitsCompleted { get; set; }

            // Field Work Orders & Logged Hours
            public int WorkOrdersAssigned { get; set; }
            public int WorkOrdersCompleted { get; set; }
            public double FieldHoursLogged { get; set; }

            // Project Engineering & Site Execution
            public int DprsSubmitted { get; set; }
            public int OnSiteDprAttendanceDays { get; set; }
            public int TechnicalHandoversCompleted { get; set; }
            public int SiteSpotChecksCompleted { get; set; }
            public int MaterialReceivingsLogged { get; set; }
            public int SiteItemProcurementsLogged { get; set; }
            public int MomMeetingsLed { get; set; }
            public int SafetyToolBoxTalksLed { get; set; }
            public int SafetyTrainingsLed { get; set; }

            // Procurement, Billing, Travel & Payroll Recognition
            public int ProcurementRequestsHandled { get; set; }
            public int SalesInvoicesIssued { get; set; }
            public decimal SalesInvoicesBilledValue { get; set; }
            public int ArfsHandled { get; set; }
            public int ExpensesSubmitted { get; set; }
            public int VehicleTripsLogged { get; set; }
            public double VehicleKmTraveled { get; set; }
            public decimal BonusesEarned { get; set; }
            public decimal PenaltiesRecorded { get; set; }
            public int AuditActionsCount { get; set; }
        }

        private async Task<object> QueryCeoWorkerAndTeamPerformanceAsync(JsonElement args, CancellationToken ct)
        {
            var (tenantId, _, _) = RequireContext();
            if (!await IsCeoAsync())
            {
                return new { error = "Permission denied: Only the CEO can access company-wide worker and team performance analytics.", code = "permission_denied" };
            }

            int months = GetInt(args, "months", 6);
            int daysArg = GetInt(args, "days", 0);
            int lookbackDays = daysArg > 0
                ? Math.Clamp(daysArg, 1, 1825)
                : Math.Clamp((months <= 0 ? 6 : months) * 30, 7, 1825);
            var sinceUtc = DateTime.UtcNow.AddDays(-lookbackDays);
            var filterQuery = GetStr(args, "query").Trim().ToLowerInvariant();
            var limit = Math.Clamp(GetInt(args, "limit", 15), 1, 40);

            var users = await _db.Users.AsNoTracking()
                .Where(u => u.TenantId == tenantId)
                .Select(u => new
                {
                    u.Id,
                    u.FullName,
                    u.Email,
                    u.Designation,
                    u.Region,
                    u.IsActive
                })
                .ToListAsync(ct);

            var userIds = users.Select(u => u.Id).ToList();
            var userRolePairs = userIds.Count == 0
                ? new List<(string UserId, string RoleName)>()
                : (await (from ur in _db.UserRoles.AsNoTracking()
                          join r in _db.Roles.AsNoTracking() on ur.RoleId equals r.Id
                          where userIds.Contains(ur.UserId)
                          select new { ur.UserId, RoleName = r.Name ?? "" })
                    .ToListAsync(ct))
                    .Select(x => (x.UserId, x.RoleName))
                    .ToList();

            var rolesByUser = userRolePairs
                .GroupBy(x => x.UserId)
                .ToDictionary(
                    g => g.Key,
                    g => g.Select(x => x.RoleName).Where(r => !string.IsNullOrWhiteSpace(r)).Distinct(StringComparer.OrdinalIgnoreCase).ToList());

            var employeeInfos = await SafeQueryAsync(() => _db.EmployeeInfos.AsNoTracking()
                .Where(e => e.TenantId == tenantId)
                .Select(e => new { e.EmployeeName, e.EmailAddress, e.Designation, EmploymentType = (string?)e.EmploymentType ?? "", e.IsActive })
                .ToListAsync(ct), new());

            var byId = new Dictionary<string, WorkerPerfAccumulator>(StringComparer.OrdinalIgnoreCase);
            var byEmail = new Dictionary<string, WorkerPerfAccumulator>(StringComparer.OrdinalIgnoreCase);
            var byName = new Dictionary<string, WorkerPerfAccumulator>(StringComparer.OrdinalIgnoreCase);
            var allWorkers = new List<WorkerPerfAccumulator>();

            foreach (var u in users)
            {
                rolesByUser.TryGetValue(u.Id, out var rList);
                rList ??= new List<string>();
                if (rList.Count == 1 && string.Equals(rList[0], Roles.Customers, StringComparison.OrdinalIgnoreCase))
                    continue;

                var displayName = !string.IsNullOrWhiteSpace(u.FullName)
                    ? u.FullName.Trim()
                    : (!string.IsNullOrWhiteSpace(u.Email) ? u.Email.Trim() : $"User {u.Id}");

                var acc = new WorkerPerfAccumulator
                {
                    Key = $"user:{u.Id}",
                    UserId = u.Id,
                    Name = displayName,
                    Email = (u.Email ?? string.Empty).Trim(),
                    Designation = (u.Designation ?? string.Empty).Trim(),
                    Region = (u.Region ?? string.Empty).Trim(),
                    Roles = rList,
                    IsCeoAccount = rList.Any(r => string.Equals(r, Roles.Admin, StringComparison.OrdinalIgnoreCase) || string.Equals(r, "Admin", StringComparison.OrdinalIgnoreCase)),
                    IsActive = u.IsActive
                };

                allWorkers.Add(acc);
                byId[u.Id] = acc;
                if (!string.IsNullOrWhiteSpace(acc.Email) && !byEmail.ContainsKey(acc.Email))
                    byEmail[acc.Email] = acc;
                if (!string.IsNullOrWhiteSpace(acc.Name) && !byName.ContainsKey(acc.Name))
                    byName[acc.Name] = acc;
            }

            foreach (var emp in employeeInfos)
            {
                var eName = (emp.EmployeeName ?? string.Empty).Trim();
                var eMail = (emp.EmailAddress ?? string.Empty).Trim();
                if (!string.IsNullOrWhiteSpace(eMail) && byEmail.TryGetValue(eMail, out var existingByMail))
                {
                    if (string.IsNullOrWhiteSpace(existingByMail.Designation) && !string.IsNullOrWhiteSpace(emp.Designation))
                        existingByMail.Designation = emp.Designation.Trim();
                    continue;
                }
                if (!string.IsNullOrWhiteSpace(eName) && byName.TryGetValue(eName, out var existingByName))
                {
                    if (string.IsNullOrWhiteSpace(existingByName.Designation) && !string.IsNullOrWhiteSpace(emp.Designation))
                        existingByName.Designation = emp.Designation.Trim();
                    continue;
                }
                if (!string.IsNullOrWhiteSpace(eName))
                {
                    var empAcc = new WorkerPerfAccumulator
                    {
                        Key = $"emp:{eName.ToLowerInvariant()}",
                        Name = eName,
                        Email = eMail,
                        Designation = !string.IsNullOrWhiteSpace(emp.Designation) ? emp.Designation.Trim() : (emp.EmploymentType ?? "Employee"),
                        Roles = new List<string> { string.IsNullOrWhiteSpace(emp.EmploymentType) ? "Employee" : emp.EmploymentType },
                        IsActive = emp.IsActive
                    };
                    allWorkers.Add(empAcc);
                    byName[eName] = empAcc;
                    if (!string.IsNullOrWhiteSpace(eMail) && !byEmail.ContainsKey(eMail))
                        byEmail[eMail] = empAcc;
                }
            }

            WorkerPerfAccumulator ResolveOrAddNamedWorker(string? rawName, string fallbackRole)
            {
                var clean = (rawName ?? string.Empty).Trim();
                if (byName.TryGetValue(clean, out var found))
                    return found;
                var matchPartial = allWorkers.FirstOrDefault(w =>
                    !string.IsNullOrWhiteSpace(w.Name) &&
                    (string.Equals(w.Name, clean, StringComparison.OrdinalIgnoreCase) ||
                     (clean.Length >= 5 && w.Name.Contains(clean, StringComparison.OrdinalIgnoreCase))));
                if (matchPartial != null)
                    return matchPartial;

                var created = new WorkerPerfAccumulator
                {
                    Key = $"field:{clean.ToLowerInvariant()}",
                    Name = clean,
                    Designation = fallbackRole,
                    Roles = new List<string> { fallbackRole },
                    IsActive = true
                };
                allWorkers.Add(created);
                byName[clean] = created;
                return created;
            }

            // 1. Quotations
            var quotes = await SafeQueryAsync(() => _db.Quotations.AsNoTracking()
                .Where(q => q.TenantId == tenantId && !q.IsDeleted && q.CreatedAt >= sinceUtc)
                .Select(q => new { CreatedByUserId = (string?)q.CreatedByUserId ?? "", q.Status, q.GrandTotal })
                .ToListAsync(ct), new());
            foreach (var q in quotes)
            {
                if (!string.IsNullOrWhiteSpace(q.CreatedByUserId) && byId.TryGetValue(q.CreatedByUserId, out var w))
                {
                    w.QuotationsCreated++;
                    w.TotalQuotedValue += q.GrandTotal;
                    if (q.Status == QuotationStatus.Approved)
                    {
                        w.QuotationsApproved++;
                        w.ApprovedQuotedValue += q.GrandTotal;
                    }
                }
            }

            // 2. Supply Quotations
            var supplyQuotes = await SafeQueryAsync(() => _db.SupplyQuotations.AsNoTracking()
                .Where(q => q.TenantId == tenantId && !q.IsDeleted && (q.QuoteDate >= sinceUtc || q.UpdatedAt >= sinceUtc))
                .Select(q => new { CreatedByUserId = (string?)q.CreatedByUserId ?? "", q.GrandTotal })
                .ToListAsync(ct), new());
            foreach (var sq in supplyQuotes)
            {
                if (!string.IsNullOrWhiteSpace(sq.CreatedByUserId) && byId.TryGetValue(sq.CreatedByUserId, out var w))
                {
                    w.SupplyQuotationsCreated++;
                    w.SupplyQuotedValue += sq.GrandTotal;
                }
            }

            // 3. Sales Leads & BOQ Submittals
            var leads = await SafeQueryAsync(() => _db.SalesLeads.AsNoTracking()
                .Where(l => l.TenantId == tenantId && !l.IsDeleted && l.CreatedAt >= sinceUtc)
                .Select(l => new
                {
                    SalesmanUserId = (string?)l.SalesmanUserId ?? "",
                    l.AssignedEstimatorId,
                    HasBoq = (l.BOQFileUrl != null && l.BOQFileUrl != "") || (l.DrawingsFileUrl != null && l.DrawingsFileUrl != ""),
                    HasQuote = l.QuotationId != null
                })
                .ToListAsync(ct), new());
            foreach (var l in leads)
            {
                if (!string.IsNullOrWhiteSpace(l.SalesmanUserId) && byId.TryGetValue(l.SalesmanUserId, out var sw))
                {
                    sw.SalesLeadsGenerated++;
                    if (l.HasBoq) sw.BoqSubmittalsUploaded++;
                    if (l.HasQuote) sw.LeadsConvertedToQuotation++;
                }
                if (!string.IsNullOrWhiteSpace(l.AssignedEstimatorId) && byId.TryGetValue(l.AssignedEstimatorId, out var ew))
                {
                    ew.BoqsAssignedAsEstimator++;
                }
            }

            // 4. Client Site Visits
            var visits = await SafeQueryAsync(() => _db.SiteVisits.AsNoTracking()
                .Where(v => v.TenantId == tenantId && !v.IsDeleted && v.CreatedAt >= sinceUtc && v.SalesLead != null)
                .Select(v => (string?)v.SalesLead!.SalesmanUserId ?? "")
                .ToListAsync(ct), new());
            foreach (var smId in visits)
            {
                if (!string.IsNullOrWhiteSpace(smId) && byId.TryGetValue(smId, out var w))
                    w.ClientSiteVisitsCompleted++;
            }

            // 5. Work Orders & Field Time Logs
            var workOrders = await SafeQueryAsync(() => _db.WorkOrders.AsNoTracking()
                .Where(wo => wo.TenantId == tenantId && !wo.IsDeleted &&
                             (wo.CreatedAt >= sinceUtc || wo.UpdatedAt >= sinceUtc || wo.ScheduledDate >= sinceUtc))
                .Select(wo => new { wo.TechnicianId, wo.Status })
                .ToListAsync(ct), new());
            foreach (var wo in workOrders)
            {
                if (!string.IsNullOrWhiteSpace(wo.TechnicianId) && byId.TryGetValue(wo.TechnicianId, out var w))
                {
                    w.WorkOrdersAssigned++;
                    if (wo.Status == WorkOrderStatus.Completed || wo.Status == WorkOrderStatus.Approved)
                        w.WorkOrdersCompleted++;
                }
            }

            var timeLogs = await SafeQueryAsync(() => _db.TimeLogs.AsNoTracking()
                .Where(t => t.TenantId == tenantId && t.CheckInTime >= sinceUtc && t.CheckOutTime != null)
                .Select(t => new { TechnicianId = (string?)t.TechnicianId ?? "", t.CheckInTime, CheckOut = t.CheckOutTime!.Value })
                .ToListAsync(ct), new());
            foreach (var tl in timeLogs)
            {
                if (!string.IsNullOrWhiteSpace(tl.TechnicianId) && byId.TryGetValue(tl.TechnicianId, out var w))
                {
                    double hrs = Math.Max(0, (tl.CheckOut - tl.CheckInTime).TotalHours);
                    w.FieldHoursLogged += Math.Min(hrs, 24.0);
                }
            }

            // 6. Daily Progress Reports (DPRs) & On-Site DPR Worker Attendance
            var dprs = await SafeQueryAsync(() => _db.DailyProgressReports.AsNoTracking()
                .Where(d => d.TenantId == tenantId && !d.IsDeleted && (d.Date >= sinceUtc || d.CreatedAt >= sinceUtc))
                .Select(d => new { CreatedByUserId = (string?)d.CreatedByUserId ?? "", SiteInCharge = (string?)d.SiteInCharge ?? "" })
                .ToListAsync(ct), new());
            foreach (var d in dprs)
            {
                if (!string.IsNullOrWhiteSpace(d.CreatedByUserId) && byId.TryGetValue(d.CreatedByUserId, out var cw))
                    cw.DprsSubmitted++;
                else if (!string.IsNullOrWhiteSpace(d.SiteInCharge))
                    ResolveOrAddNamedWorker(d.SiteInCharge, "Site In-Charge").DprsSubmitted++;
            }

            var dprEmps = await SafeQueryAsync(() => _db.DprEmployees.AsNoTracking()
                .Where(de => de.TenantId == tenantId && !de.IsDeleted && de.CreatedAt >= sinceUtc)
                .Select(de => (string?)de.EmployeeName ?? "")
                .ToListAsync(ct), new());
            foreach (var empName in dprEmps)
            {
                if (!string.IsNullOrWhiteSpace(empName))
                    ResolveOrAddNamedWorker(empName, "Field Site Worker").OnSiteDprAttendanceDays++;
            }

            // 7. Project Technical Handovers, Spot Checks, Material Receivings, Item Procurements & MOMs
            var handoverUsers = await SafeQueryAsync(() => _db.ProjectTechnicalHandovers.AsNoTracking()
                .Where(h => h.TenantId == tenantId && !h.IsDeleted && h.CreatedAt >= sinceUtc)
                .Select(h => (string?)h.CreatedByUserId ?? "")
                .ToListAsync(ct), new());
            foreach (var uid in handoverUsers)
                if (!string.IsNullOrWhiteSpace(uid) && byId.TryGetValue(uid, out var w)) w.TechnicalHandoversCompleted++;

            var spotUsers = await SafeQueryAsync(() => _db.ProjectSpotCheckSites.AsNoTracking()
                .Where(s => s.TenantId == tenantId && !s.IsDeleted && s.CreatedAt >= sinceUtc)
                .Select(s => (string?)s.CreatedByUserId ?? "")
                .ToListAsync(ct), new());
            foreach (var uid in spotUsers)
                if (!string.IsNullOrWhiteSpace(uid) && byId.TryGetValue(uid, out var w)) w.SiteSpotChecksCompleted++;

            var mrfUsers = await SafeQueryAsync(() => _db.MaterialReceivingForms.AsNoTracking()
                .Where(m => m.TenantId == tenantId && !m.IsDeleted && m.CreatedAt >= sinceUtc)
                .Select(m => (string?)m.CreatedByUserId ?? "")
                .ToListAsync(ct), new());
            foreach (var uid in mrfUsers)
                if (!string.IsNullOrWhiteSpace(uid) && byId.TryGetValue(uid, out var w)) w.MaterialReceivingsLogged++;

            var itemProcUsers = await SafeQueryAsync(() => _db.ItemProcurements.AsNoTracking()
                .Where(ip => ip.TenantId == tenantId && !ip.IsDeleted && ip.CreatedAt >= sinceUtc)
                .Select(ip => (string?)ip.CreatedByUserId ?? "")
                .ToListAsync(ct), new());
            foreach (var uid in itemProcUsers)
                if (!string.IsNullOrWhiteSpace(uid) && byId.TryGetValue(uid, out var w)) w.SiteItemProcurementsLogged++;

            var momUsers = await SafeQueryAsync(() => _db.MomMeetings.AsNoTracking()
                .Where(m => m.TenantId == tenantId && !m.IsDeleted && m.CreatedAt >= sinceUtc)
                .Select(m => (string?)m.CreatedByUserId ?? "")
                .ToListAsync(ct), new());
            foreach (var uid in momUsers)
                if (!string.IsNullOrWhiteSpace(uid) && byId.TryGetValue(uid, out var w)) w.MomMeetingsLed++;

            var execMomUsers = await SafeQueryAsync(() => _db.MeetingMinutesExecutions.AsNoTracking()
                .Where(m => m.TenantId == tenantId && !m.IsDeleted && m.CreatedAt >= sinceUtc)
                .Select(m => (string?)m.CreatedByUserId ?? "")
                .ToListAsync(ct), new());
            foreach (var uid in execMomUsers)
                if (!string.IsNullOrWhiteSpace(uid) && byId.TryGetValue(uid, out var w)) w.MomMeetingsLed++;

            // 8. HSE ToolBox Talks & Trainings
            var tbts = await SafeQueryAsync(() => _db.ToolBoxTalks.AsNoTracking()
                .Where(t => t.TenantId == tenantId && !t.IsDeleted && (t.Date >= sinceUtc || t.CreatedAt >= sinceUtc))
                .Select(t => (string?)t.TbtPerformedBy ?? "")
                .ToListAsync(ct), new());
            foreach (var performer in tbts)
                if (!string.IsNullOrWhiteSpace(performer))
                    ResolveOrAddNamedWorker(performer, "HSE / Site Supervisor").SafetyToolBoxTalksLed++;

            var trainings = await SafeQueryAsync(() => _db.TrainingDetails.AsNoTracking()
                .Where(t => t.TenantId == tenantId && !t.IsDeleted && (t.Date >= sinceUtc || t.CreatedAt >= sinceUtc))
                .Select(t => (string?)t.TrainerName ?? "")
                .ToListAsync(ct), new());
            foreach (var trainer in trainings)
                if (!string.IsNullOrWhiteSpace(trainer))
                    ResolveOrAddNamedWorker(trainer, "Safety Trainer").SafetyTrainingsLed++;

            // 9. Procurement, Tax Sales Invoices, Vehicle Travel & Payroll Bonuses/Penalties
            var procReqs = await SafeQueryAsync(() => _db.ProcurementRequests.AsNoTracking()
                .Where(p => p.TenantId == tenantId && p.CreatedAt >= sinceUtc)
                .Select(p => new { SupervisorEmail = (string?)p.SupervisorEmail ?? "", p.AssignedExecutiveEmail })
                .ToListAsync(ct), new());
            foreach (var pr in procReqs)
            {
                if (!string.IsNullOrWhiteSpace(pr.SupervisorEmail) && byEmail.TryGetValue(pr.SupervisorEmail.Trim(), out var sup))
                    sup.ProcurementRequestsHandled++;
                if (!string.IsNullOrWhiteSpace(pr.AssignedExecutiveEmail) &&
                    !string.Equals(pr.AssignedExecutiveEmail, pr.SupervisorEmail, StringComparison.OrdinalIgnoreCase) &&
                    byEmail.TryGetValue(pr.AssignedExecutiveEmail.Trim(), out var exec))
                    exec.ProcurementRequestsHandled++;
            }

            var salesInvs = await SafeQueryAsync(() => _db.SalesInvoices.AsNoTracking()
                .Where(si => si.TenantId == tenantId && !si.IsDeleted && (si.InvoiceDate >= sinceUtc || si.UpdatedAt >= sinceUtc))
                .Select(si => new { CreatedByUserId = (string?)si.CreatedByUserId ?? "", si.GrandTotal })
                .ToListAsync(ct), new());
            foreach (var si in salesInvs)
            {
                if (!string.IsNullOrWhiteSpace(si.CreatedByUserId) && byId.TryGetValue(si.CreatedByUserId, out var w))
                {
                    w.SalesInvoicesIssued++;
                    w.SalesInvoicesBilledValue += si.GrandTotal;
                }
            }

            var arfs = await SafeQueryAsync(() => _db.AmountRequestForms.AsNoTracking()
                .Where(a => a.TenantId == tenantId && !a.IsDeleted && a.CreatedAt >= sinceUtc)
                .Select(a => new { EmployeeEmail = (string?)a.EmployeeEmail ?? "", EmployeeName = (string?)a.EmployeeName ?? "" })
                .ToListAsync(ct), new());
            foreach (var arf in arfs)
            {
                if (!string.IsNullOrWhiteSpace(arf.EmployeeEmail) && byEmail.TryGetValue(arf.EmployeeEmail.Trim(), out var aw))
                    aw.ArfsHandled++;
                else if (!string.IsNullOrWhiteSpace(arf.EmployeeName) && byName.TryGetValue(arf.EmployeeName.Trim(), out var anw))
                    anw.ArfsHandled++;
            }

            var exps = await SafeQueryAsync(() => _db.Expenses.AsNoTracking()
                .Where(e => e.TenantId == tenantId && !e.IsDeleted && e.CreatedAt >= sinceUtc)
                .Select(e => (string?)e.CreatedByEmail ?? "")
                .ToListAsync(ct), new());
            foreach (var expMail in exps)
            {
                if (!string.IsNullOrWhiteSpace(expMail) && byEmail.TryGetValue(expMail.Trim(), out var ew))
                    ew.ExpensesSubmitted++;
            }

            var travels = await SafeQueryAsync(() => _db.VehicleTravelForms.AsNoTracking()
                .Where(v => v.TenantId == tenantId && !v.IsDeleted && v.CreatedAt >= sinceUtc)
                .Select(v => new { CreatedByUserId = (string?)v.CreatedByUserId ?? "", EmployeeName = (string?)v.EmployeeName ?? "", v.StartReading, v.EndReading })
                .ToListAsync(ct), new());
            foreach (var tr in travels)
            {
                WorkerPerfAccumulator? w = null;
                if (!string.IsNullOrWhiteSpace(tr.CreatedByUserId)) byId.TryGetValue(tr.CreatedByUserId, out w);
                if (w == null && !string.IsNullOrWhiteSpace(tr.EmployeeName)) w = ResolveOrAddNamedWorker(tr.EmployeeName, "Field Staff");
                if (w != null)
                {
                    w.VehicleTripsLogged++;
                    if (tr.EndReading > tr.StartReading)
                        w.VehicleKmTraveled += (tr.EndReading - tr.StartReading);
                }
            }

            var payslips = await SafeQueryAsync(() => _db.Payslips.AsNoTracking()
                .Where(ps => ps.TenantId == tenantId && !ps.IsDeleted && (ps.PeriodEnd >= sinceUtc || ps.UpdatedAt >= sinceUtc))
                .Select(ps => new { UserId = (string?)ps.UserId ?? "", ps.TotalBonuses, ps.TotalPenalties })
                .ToListAsync(ct), new());
            foreach (var ps in payslips)
            {
                if (!string.IsNullOrWhiteSpace(ps.UserId) && byId.TryGetValue(ps.UserId, out var w))
                {
                    w.BonusesEarned += ps.TotalBonuses;
                    w.PenaltiesRecorded += ps.TotalPenalties;
                }
            }

            var auditCounts = await SafeQueryAsync(() => _db.AuditLogs.AsNoTracking()
                .Where(a => a.TenantId == tenantId && a.Timestamp >= sinceUtc)
                .GroupBy(a => a.UserId)
                .Select(g => new { UserId = (string?)g.Key ?? "", Count = g.Count() })
                .ToListAsync(ct), new());
            foreach (var ac in auditCounts)
            {
                if (!string.IsNullOrWhiteSpace(ac.UserId) && byId.TryGetValue(ac.UserId, out var w))
                    w.AuditActionsCount = ac.Count;
            }

            var settings = await _branding.GetCurrentAsync();
            var currency = string.IsNullOrWhiteSpace(settings.Currency) ? "PKR" : settings.Currency;

            var scored = allWorkers
                .Select(w =>
                {
                    double commercialScore =
                        (w.QuotationsApproved * 25.0) +
                        (w.QuotationsCreated * 9.0) +
                        (w.SupplyQuotationsCreated * 9.0) +
                        (w.BoqsAssignedAsEstimator * 8.0) +
                        (w.SalesLeadsGenerated * 8.0) +
                        (w.BoqSubmittalsUploaded * 11.0) +
                        (w.LeadsConvertedToQuotation * 14.0) +
                        (w.ClientSiteVisitsCompleted * 10.0) +
                        Math.Min(60.0, (double)(w.ApprovedQuotedValue / 250000m)) +
                        Math.Min(35.0, (double)(w.TotalQuotedValue / 500000m));

                    double fieldScore =
                        (w.WorkOrdersCompleted * 20.0) +
                        (w.WorkOrdersAssigned * 4.0) +
                        Math.Min(50.0, w.FieldHoursLogged * 1.5) +
                        (w.OnSiteDprAttendanceDays * 10.0) +
                        (w.VehicleTripsLogged * 5.0);

                    double engineeringScore =
                        (w.DprsSubmitted * 12.0) +
                        (w.TechnicalHandoversCompleted * 18.0) +
                        (w.SiteSpotChecksCompleted * 12.0) +
                        (w.MaterialReceivingsLogged * 9.0) +
                        (w.SiteItemProcurementsLogged * 8.0) +
                        (w.MomMeetingsLed * 8.0) +
                        (w.SafetyToolBoxTalksLed * 9.0) +
                        (w.SafetyTrainingsLed * 9.0);

                    double operationsFinanceScore =
                        (w.ProcurementRequestsHandled * 12.0) +
                        (w.SalesInvoicesIssued * 14.0) +
                        (w.ArfsHandled * 4.0) +
                        (w.ExpensesSubmitted * 4.0) +
                        Math.Min(40.0, (double)(w.SalesInvoicesBilledValue / 500000m));

                    double totalScore = Math.Round(
                        commercialScore + fieldScore + engineeringScore + operationsFinanceScore + Math.Min(35.0, w.AuditActionsCount * 0.75),
                        1);

                    var highlights = new List<string>();
                    if (w.WorkOrdersCompleted > 0) highlights.Add($"{w.WorkOrdersCompleted} completed work order(s)");
                    if (w.FieldHoursLogged > 0) highlights.Add($"{w.FieldHoursLogged:F1} field hr(s) logged");
                    if (w.DprsSubmitted > 0) highlights.Add($"{w.DprsSubmitted} DPR site report(s) led");
                    if (w.OnSiteDprAttendanceDays > 0) highlights.Add($"{w.OnSiteDprAttendanceDays} on-site DPR work day(s)");
                    if (w.QuotationsApproved > 0) highlights.Add($"{w.QuotationsApproved} approved quote(s) ({currency} {w.ApprovedQuotedValue:N0})");
                    if (w.QuotationsCreated > 0) highlights.Add($"{w.QuotationsCreated} quotation(s) prepared ({currency} {w.TotalQuotedValue:N0})");
                    if (w.SupplyQuotationsCreated > 0) highlights.Add($"{w.SupplyQuotationsCreated} supply quote(s) ({currency} {w.SupplyQuotedValue:N0})");
                    if (w.SalesLeadsGenerated > 0) highlights.Add($"{w.SalesLeadsGenerated} sales lead(s) ({w.BoqSubmittalsUploaded} BOQs)");
                    if (w.ClientSiteVisitsCompleted > 0) highlights.Add($"{w.ClientSiteVisitsCompleted} client site visit(s)");
                    if (w.TechnicalHandoversCompleted > 0) highlights.Add($"{w.TechnicalHandoversCompleted} technical handover(s)");
                    if (w.SiteSpotChecksCompleted > 0) highlights.Add($"{w.SiteSpotChecksCompleted} site spot check(s)");
                    if (w.MaterialReceivingsLogged > 0) highlights.Add($"{w.MaterialReceivingsLogged} material receiving(s)");
                    if (w.MomMeetingsLed > 0) highlights.Add($"{w.MomMeetingsLed} project MOM(s)");
                    if (w.SafetyToolBoxTalksLed > 0) highlights.Add($"{w.SafetyToolBoxTalksLed} safety toolbox talk(s)");
                    if (w.ProcurementRequestsHandled > 0) highlights.Add($"{w.ProcurementRequestsHandled} procurement requisition(s)");
                    if (w.SalesInvoicesIssued > 0) highlights.Add($"{w.SalesInvoicesIssued} tax invoice(s) ({currency} {w.SalesInvoicesBilledValue:N0})");
                    if (w.ArfsHandled > 0) highlights.Add($"{w.ArfsHandled} ARF advance(s)");
                    if (w.ExpensesSubmitted > 0) highlights.Add($"{w.ExpensesSubmitted} expense report(s)");
                    if (w.VehicleTripsLogged > 0) highlights.Add($"{w.VehicleTripsLogged} vehicle trip(s) ({w.VehicleKmTraveled:F0} km)");
                    if (w.BonusesEarned > 0) highlights.Add($"{currency} {w.BonusesEarned:N0} payroll bonus(es)");
                    if (highlights.Count == 0 && w.AuditActionsCount > 0) highlights.Add($"{w.AuditActionsCount} recorded ERP actions");

                    return new
                    {
                        Worker = w,
                        TotalScore = totalScore,
                        CommercialScore = Math.Round(commercialScore, 1),
                        FieldScore = Math.Round(fieldScore, 1),
                        EngineeringScore = Math.Round(engineeringScore, 1),
                        OperationsFinanceScore = Math.Round(operationsFinanceScore, 1),
                        Highlights = highlights
                    };
                })
                .Where(x => string.IsNullOrWhiteSpace(filterQuery) ||
                            x.Worker.Name.ToLowerInvariant().Contains(filterQuery) ||
                            x.Worker.Email.ToLowerInvariant().Contains(filterQuery) ||
                            x.Worker.Designation.ToLowerInvariant().Contains(filterQuery) ||
                            x.Worker.Roles.Any(r => r.ToLowerInvariant().Contains(filterQuery)))
                .OrderByDescending(x => x.Worker.IsCeoAccount ? -1 : 1) // Put staff/workers ahead of CEO when comparing worker output, while still showing CEO if queried
                .ThenByDescending(x => x.TotalScore)
                .ToList();

            // Re-sort strictly by TotalScore for pure performance ranking, while explicitly surfacing Best Non-CEO Staff Worker first!
            var rankedByScore = scored
                .OrderByDescending(x => x.TotalScore)
                .ThenByDescending(x => x.Worker.WorkOrdersCompleted + x.Worker.QuotationsApproved + x.Worker.DprsSubmitted + x.Worker.OnSiteDprAttendanceDays)
                .ToList();

            var topStaffWorker = rankedByScore.FirstOrDefault(x => !x.Worker.IsCeoAccount && x.TotalScore > 0)
                                 ?? rankedByScore.FirstOrDefault(x => x.TotalScore > 0);

            var topSalesAndEstimation = rankedByScore.FirstOrDefault(x => !x.Worker.IsCeoAccount && x.CommercialScore > 0);
            var topFieldAndSite = rankedByScore.FirstOrDefault(x => !x.Worker.IsCeoAccount && x.FieldScore > 0);
            var topProjectEngineering = rankedByScore.FirstOrDefault(x => !x.Worker.IsCeoAccount && x.EngineeringScore > 0);
            var topProcurementAndFinance = rankedByScore.FirstOrDefault(x => !x.Worker.IsCeoAccount && x.OperationsFinanceScore > 0);

            var rankedRows = rankedByScore
                .Take(limit)
                .Select((x, idx) => new
                {
                    rank = idx + 1,
                    name = x.Worker.Name,
                    email = x.Worker.Email,
                    roles = x.Worker.Roles,
                    designation = x.Worker.Designation,
                    isCeoAccount = x.Worker.IsCeoAccount,
                    performanceScore = x.TotalScore,
                    summaryHighlights = x.Highlights.Count > 0 ? string.Join(", ", x.Highlights) : "No logged deliverables in this period",
                    metrics = new
                    {
                        workOrdersCompleted = x.Worker.WorkOrdersCompleted,
                        workOrdersAssigned = x.Worker.WorkOrdersAssigned,
                        fieldHoursLogged = Math.Round(x.Worker.FieldHoursLogged, 1),
                        dprsSubmitted = x.Worker.DprsSubmitted,
                        onSiteDprAttendanceDays = x.Worker.OnSiteDprAttendanceDays,
                        quotationsCreated = x.Worker.QuotationsCreated,
                        quotationsApproved = x.Worker.QuotationsApproved,
                        totalQuotedValue = x.Worker.TotalQuotedValue,
                        approvedQuotedValue = x.Worker.ApprovedQuotedValue,
                        supplyQuotationsCreated = x.Worker.SupplyQuotationsCreated,
                        supplyQuotedValue = x.Worker.SupplyQuotedValue,
                        salesLeadsGenerated = x.Worker.SalesLeadsGenerated,
                        boqSubmittalsUploaded = x.Worker.BoqSubmittalsUploaded,
                        clientSiteVisitsCompleted = x.Worker.ClientSiteVisitsCompleted,
                        technicalHandoversCompleted = x.Worker.TechnicalHandoversCompleted,
                        siteSpotChecksCompleted = x.Worker.SiteSpotChecksCompleted,
                        materialReceivingsLogged = x.Worker.MaterialReceivingsLogged,
                        momMeetingsLed = x.Worker.MomMeetingsLed,
                        safetyToolBoxTalksLed = x.Worker.SafetyToolBoxTalksLed,
                        procurementRequestsHandled = x.Worker.ProcurementRequestsHandled,
                        salesInvoicesIssued = x.Worker.SalesInvoicesIssued,
                        salesInvoicesBilledValue = x.Worker.SalesInvoicesBilledValue,
                        vehicleTripsLogged = x.Worker.VehicleTripsLogged,
                        vehicleKmTraveled = Math.Round(x.Worker.VehicleKmTraveled, 1),
                        bonusesEarned = x.Worker.BonusesEarned,
                        auditActionsCount = x.Worker.AuditActionsCount
                    }
                })
                .ToList();

            return new
            {
                periodDays = lookbackDays,
                sinceDateUtc = sinceUtc.ToString("yyyy-MM-dd"),
                currency,
                totalWorkersEvaluated = rankedByScore.Count,
                activeContributorsInPeriod = rankedByScore.Count(x => x.TotalScore > 0),
                bestPerformingWorker = topStaffWorker == null ? null : new
                {
                    name = topStaffWorker.Worker.Name,
                    email = topStaffWorker.Worker.Email,
                    roles = topStaffWorker.Worker.Roles,
                    designation = topStaffWorker.Worker.Designation,
                    performanceScore = topStaffWorker.TotalScore,
                    whyBest = string.Join(", ", topStaffWorker.Highlights)
                },
                departmentLeaders = new
                {
                    salesAndEstimation = topSalesAndEstimation == null ? null : new { name = topSalesAndEstimation.Worker.Name, score = topSalesAndEstimation.CommercialScore, highlights = string.Join(", ", topSalesAndEstimation.Highlights) },
                    fieldAndSiteExecution = topFieldAndSite == null ? null : new { name = topFieldAndSite.Worker.Name, score = topFieldAndSite.FieldScore, highlights = string.Join(", ", topFieldAndSite.Highlights) },
                    projectEngineering = topProjectEngineering == null ? null : new { name = topProjectEngineering.Worker.Name, score = topProjectEngineering.EngineeringScore, highlights = string.Join(", ", topProjectEngineering.Highlights) },
                    procurementAndFinance = topProcurementAndFinance == null ? null : new { name = topProcurementAndFinance.Worker.Name, score = topProcurementAndFinance.OperationsFinanceScore, highlights = string.Join(", ", topProcurementAndFinance.Highlights) }
                },
                leaderboard = rankedRows
            };
        }

        private async Task<object> QueryCeoHrEmployeesAndPayrollAsync(JsonElement args, CancellationToken ct)
        {
            var (tenantId, _, _) = RequireContext();
            if (!await IsCeoAsync())
            {
                return new { error = "Permission denied: Only the CEO can access company-wide HR, employee directory, and payroll records.", code = "permission_denied" };
            }

            var queryText = GetStr(args, "query").Trim().ToLowerInvariant();
            var limit = ClampLimit(GetInt(args, "limit", 15));

            var usersRaw = await _db.Users.AsNoTracking()
                .Where(u => u.TenantId == tenantId)
                .Select(u => new { u.Id, u.FullName, u.Email, u.Designation, u.Region, u.IsActive, u.CustomArfLimit })
                .ToListAsync(ct);

            var uIds = usersRaw.Select(u => u.Id).ToList();
            var uRoles = uIds.Count == 0
                ? new Dictionary<string, List<string>>()
                : (await (from ur in _db.UserRoles.AsNoTracking()
                          join r in _db.Roles.AsNoTracking() on ur.RoleId equals r.Id
                          where uIds.Contains(ur.UserId)
                          select new { ur.UserId, RoleName = r.Name ?? "" }).ToListAsync(ct))
                    .GroupBy(x => x.UserId)
                    .ToDictionary(g => g.Key, g => g.Select(x => x.RoleName).Distinct().ToList());

            var systemUsers = usersRaw
                .Select(u => new
                {
                    u.Id,
                    name = u.FullName,
                    email = u.Email,
                    designation = u.Designation,
                    region = u.Region,
                    isActive = u.IsActive,
                    customArfLimit = u.CustomArfLimit,
                    roles = uRoles.TryGetValue(u.Id, out var rl) ? rl : new List<string>()
                })
                .Where(u => string.IsNullOrWhiteSpace(queryText) ||
                            (u.name != null && u.name.ToLowerInvariant().Contains(queryText)) ||
                            (u.email != null && u.email.ToLowerInvariant().Contains(queryText)) ||
                            (u.designation != null && u.designation.ToLowerInvariant().Contains(queryText)) ||
                            u.roles.Any(r => r.ToLowerInvariant().Contains(queryText)))
                .Take(limit)
                .ToList();

            var empQuery = _db.EmployeeInfos.AsNoTracking().Where(e => e.TenantId == tenantId);
            if (!string.IsNullOrWhiteSpace(queryText))
            {
                empQuery = empQuery.Where(e =>
                    (e.EmployeeName != null && e.EmployeeName.ToLower().Contains(queryText)) ||
                    (e.EmployeeNumber != null && e.EmployeeNumber.ToLower().Contains(queryText)) ||
                    (e.Designation != null && e.Designation.ToLower().Contains(queryText)) ||
                    (e.EmploymentType != null && e.EmploymentType.ToLower().Contains(queryText)) ||
                    (e.EmailAddress != null && e.EmailAddress.ToLower().Contains(queryText)));
            }
            var employeeDirectory = await empQuery
                .OrderByDescending(e => e.Id)
                .Take(limit)
                .Select(e => new
                {
                    e.Id,
                    e.EmployeeNumber,
                    e.EmployeeName,
                    e.EmploymentType,
                    e.Designation,
                    e.GrossSalary,
                    e.EmailAddress,
                    e.MobileNumber,
                    city = e.PaDistrictCity,
                    e.IsActive,
                    e.CreatedAt
                })
                .ToListAsync(ct);

            var userNameById = usersRaw.ToDictionary(u => u.Id, u => !string.IsNullOrWhiteSpace(u.FullName) ? u.FullName : (u.Email ?? u.Id));

            var payslipsRaw = await SafeQueryAsync(() => _db.Payslips.AsNoTracking()
                .Where(p => p.TenantId == tenantId && !p.IsDeleted)
                .OrderByDescending(p => p.PeriodEnd)
                .Take(limit)
                .Select(p => new
                {
                    p.Id,
                    UserId = (string?)p.UserId ?? "",
                    p.PeriodStart,
                    p.PeriodEnd,
                    p.BaseSalaryAmount,
                    p.TotalBonuses,
                    p.TotalPenalties,
                    p.NetPay,
                    p.Status
                })
                .ToListAsync(ct), new());
            var payslips = payslipsRaw.Select(p => new
            {
                p.Id,
                employee = userNameById.TryGetValue(p.UserId, out var nm) ? nm : p.UserId,
                periodStart = p.PeriodStart.ToString("yyyy-MM-dd"),
                periodEnd = p.PeriodEnd.ToString("yyyy-MM-dd"),
                p.BaseSalaryAmount,
                p.TotalBonuses,
                p.TotalPenalties,
                p.NetPay,
                status = p.Status.ToString()
            }).ToList();

            var hrmConn = await SafeQueryAsync(() => _db.HrmTenantConnections.AsNoTracking()
                .Where(h => h.TenantId == tenantId && !h.IsDeleted)
                .Select(h => new { h.IsConnected, h.HrmCompanyName, h.HrmCompanyId, h.LastSyncedAt, h.LastSyncSummary })
                .FirstOrDefaultAsync(ct), null);

            var hrmVouchers = await SafeQueryAsync(() => _db.HrmFinancialVouchers.AsNoTracking()
                .Where(v => v.TenantId == tenantId && !v.IsDeleted)
                .OrderByDescending(v => v.Id)
                .Take(limit)
                .Select(v => new
                {
                    v.Id,
                    VoucherNumber = (string?)v.VoucherNumber ?? "",
                    EventType = (string?)v.EventType ?? "",
                    HrmReferenceCode = (string?)v.HrmReferenceCode ?? "",
                    SummaryDescription = (string?)v.SummaryDescription ?? "",
                    v.GrossAmount,
                    v.NetPayableAmount,
                    v.StatutoryLiabilitiesAmount,
                    v.DisbursedAmount,
                    PaymentStatus = (string?)v.PaymentStatus ?? "",
                    v.LinkedArfNumber,
                    v.CreatedAt
                })
                .ToListAsync(ct), new());

            var appFormsQuery = _db.ApplicationForms.AsNoTracking().Where(a => a.TenantId == tenantId && !a.IsDeleted);
            if (!string.IsNullOrWhiteSpace(queryText))
            {
                appFormsQuery = appFormsQuery.Where(a =>
                    (a.ApplicantName != null && a.ApplicantName.ToLower().Contains(queryText)) ||
                    (a.Subject != null && a.Subject.ToLower().Contains(queryText)) ||
                    (a.Status != null && a.Status.ToLower().Contains(queryText)));
            }
            var staffApplications = await SafeQueryAsync(() => appFormsQuery
                .OrderByDescending(a => a.Id)
                .Take(limit)
                .Select(a => new
                {
                    a.Id,
                    ApplicantName = (string?)a.ApplicantName ?? "",
                    Designation = (string?)a.Designation ?? "",
                    EmployeeType = (string?)a.EmployeeType ?? "",
                    Subject = (string?)a.Subject ?? "",
                    Status = (string?)a.Status ?? "",
                    applicationDate = a.ApplicationDate.ToString("yyyy-MM-dd")
                })
                .ToListAsync(ct), new());

            var travelForms = await SafeQueryAsync(() => _db.VehicleTravelForms.AsNoTracking()
                .Where(v => v.TenantId == tenantId && !v.IsDeleted)
                .OrderByDescending(v => v.Id)
                .Take(limit)
                .Select(v => new
                {
                    v.Id,
                    EmployeeName = (string?)v.EmployeeName ?? "",
                    VehicleName = (string?)v.VehicleName ?? "",
                    RegistrationNumber = (string?)v.RegistrationNumber ?? "",
                    kmTraveled = v.EndReading > v.StartReading ? v.EndReading - v.StartReading : 0,
                    Status = (string?)v.Status ?? "",
                    date = v.CurrentDate.ToString("yyyy-MM-dd")
                })
                .ToListAsync(ct), new());

            return new
            {
                totalSystemUsers = usersRaw.Count,
                activeSystemUsers = usersRaw.Count(u => u.IsActive),
                totalEmployeeDirectoryRecords = await SafeQueryAsync(() => _db.EmployeeInfos.AsNoTracking().CountAsync(e => e.TenantId == tenantId, ct), 0),
                systemUsers,
                employeeDirectory,
                payslips,
                enterpriseHrmConnection = hrmConn,
                hrmFinancialVouchers = hrmVouchers,
                staffApplications,
                vehicleTravelForms = travelForms
            };
        }

        private async Task<object> QueryCeoProjectsDprAndSiteExecutionAsync(JsonElement args, CancellationToken ct)
        {
            var (tenantId, _, _) = RequireContext();
            if (!await IsCeoAsync())
            {
                return new { error = "Permission denied: Only the CEO can access cross-module project DPR and site execution analytics.", code = "permission_denied" };
            }

            var queryText = GetStr(args, "query").Trim().ToLowerInvariant();
            int days = Math.Clamp(GetInt(args, "days", 180), 1, 1825);
            var sinceUtc = DateTime.UtcNow.AddDays(-days);
            var limit = ClampLimit(GetInt(args, "limit", 12));

            var dprQuery = _db.DailyProgressReports.AsNoTracking()
                .Where(d => d.TenantId == tenantId && !d.IsDeleted && (d.Date >= sinceUtc || d.CreatedAt >= sinceUtc));
            if (!string.IsNullOrWhiteSpace(queryText))
            {
                dprQuery = dprQuery.Where(d =>
                    (d.SiteInCharge != null && d.SiteInCharge.ToLower().Contains(queryText)) ||
                    (d.Site != null && d.Site.Name != null && d.Site.Name.ToLower().Contains(queryText)) ||
                    (d.NextDayActivityPlan != null && d.NextDayActivityPlan.ToLower().Contains(queryText)));
            }
            var dprs = await dprQuery
                .OrderByDescending(d => d.Date)
                .Take(limit)
                .Select(d => new
                {
                    d.Id,
                    date = d.Date.ToString("yyyy-MM-dd"),
                    siteName = d.Site != null ? d.Site.Name : "",
                    d.SiteInCharge,
                    d.TotalWorkers,
                    loggedEmployeesCount = d.Employees.Count(e => !e.IsDeleted),
                    activitiesCount = d.Activities.Count(a => !a.IsDeleted),
                    sampleActivities = d.Activities.Where(a => !a.IsDeleted).OrderBy(a => a.Id).Take(3).Select(a => a.ActivityDone).ToList(),
                    d.NextDayActivityPlan
                })
                .ToListAsync(ct);

            var handovers = await _db.ProjectTechnicalHandovers.AsNoTracking()
                .Where(h => h.TenantId == tenantId && !h.IsDeleted && h.CreatedAt >= sinceUtc)
                .OrderByDescending(h => h.Id)
                .Take(limit)
                .Select(h => new
                {
                    h.Id,
                    siteName = h.Site != null ? h.Site.Name : "",
                    customerName = h.Customer != null ? h.Customer.Name : "",
                    createdBy = h.CreatedByUser != null ? h.CreatedByUser.FullName : h.CreatedByUserId,
                    createdAt = h.CreatedAt.ToString("yyyy-MM-dd")
                })
                .ToListAsync(ct);

            var spotChecks = await _db.ProjectSpotCheckSites.AsNoTracking()
                .Where(s => s.TenantId == tenantId && !s.IsDeleted && s.CreatedAt >= sinceUtc)
                .OrderByDescending(s => s.Id)
                .Take(limit)
                .Select(s => new
                {
                    s.Id,
                    siteName = s.Site != null ? s.Site.Name : "",
                    itemsChecked = s.Items.Count,
                    createdAt = s.CreatedAt.ToString("yyyy-MM-dd")
                })
                .ToListAsync(ct);

            var materialReceivings = await _db.MaterialReceivingForms.AsNoTracking()
                .Where(m => m.TenantId == tenantId && !m.IsDeleted && m.CreatedAt >= sinceUtc)
                .OrderByDescending(m => m.Id)
                .Take(limit)
                .Select(m => new
                {
                    m.Id,
                    siteName = m.Site != null ? m.Site.Name : (m.Location ?? ""),
                    m.Location,
                    receivedBy = m.CreatedByUser != null ? m.CreatedByUser.FullName : m.CreatedByUserId,
                    lineItemsCount = m.Items.Count,
                    createdAt = m.CreatedAt.ToString("yyyy-MM-dd")
                })
                .ToListAsync(ct);

            var momMeetings = await _db.MomMeetings.AsNoTracking()
                .Where(m => m.TenantId == tenantId && !m.IsDeleted && m.CreatedAt >= sinceUtc)
                .OrderByDescending(m => m.MeetingDate)
                .Take(limit)
                .Select(m => new
                {
                    m.Id,
                    m.MeetingTitle,
                    meetingDate = m.MeetingDate.ToString("yyyy-MM-dd"),
                    siteName = m.Site != null ? m.Site.Name : m.Location,
                    m.Organizer,
                    decisionsMade = Truncate(m.DecisionsMade ?? "", 180),
                    actionItems = Truncate(m.ActionItems ?? "", 180)
                })
                .ToListAsync(ct);

            var siteVisits = await _db.SiteVisits.AsNoTracking()
                .Where(v => v.TenantId == tenantId && !v.IsDeleted && v.CreatedAt >= sinceUtc)
                .OrderByDescending(v => v.Id)
                .Take(limit)
                .Select(v => new
                {
                    v.Id,
                    v.VisitNumber,
                    leadNumber = v.SalesLead != null ? v.SalesLead.LeadNumber : "",
                    salesman = v.SalesLead != null && v.SalesLead.SalesmanUser != null ? v.SalesLead.SalesmanUser.FullName : "",
                    customer = v.SalesLead != null && v.SalesLead.Customer != null ? v.SalesLead.Customer.Name : "",
                    notes = Truncate(v.MeetingNotes ?? "", 160),
                    date = v.CreatedAt.ToString("yyyy-MM-dd")
                })
                .ToListAsync(ct);

            return new
            {
                windowDays = days,
                totalsInWindow = new
                {
                    dailyProgressReports = await _db.DailyProgressReports.AsNoTracking().CountAsync(d => d.TenantId == tenantId && !d.IsDeleted && (d.Date >= sinceUtc || d.CreatedAt >= sinceUtc), ct),
                    technicalHandovers = await _db.ProjectTechnicalHandovers.AsNoTracking().CountAsync(h => h.TenantId == tenantId && !h.IsDeleted && h.CreatedAt >= sinceUtc, ct),
                    siteSpotChecks = await _db.ProjectSpotCheckSites.AsNoTracking().CountAsync(s => s.TenantId == tenantId && !s.IsDeleted && s.CreatedAt >= sinceUtc, ct),
                    materialReceivings = await _db.MaterialReceivingForms.AsNoTracking().CountAsync(m => m.TenantId == tenantId && !m.IsDeleted && m.CreatedAt >= sinceUtc, ct),
                    siteItemProcurements = await _db.ItemProcurements.AsNoTracking().CountAsync(ip => ip.TenantId == tenantId && !ip.IsDeleted && ip.CreatedAt >= sinceUtc, ct),
                    momMeetings = await _db.MomMeetings.AsNoTracking().CountAsync(m => m.TenantId == tenantId && !m.IsDeleted && m.CreatedAt >= sinceUtc, ct),
                    executionMoms = await _db.MeetingMinutesExecutions.AsNoTracking().CountAsync(m => m.TenantId == tenantId && !m.IsDeleted && m.CreatedAt >= sinceUtc, ct),
                    clientSiteVisits = await _db.SiteVisits.AsNoTracking().CountAsync(v => v.TenantId == tenantId && !v.IsDeleted && v.CreatedAt >= sinceUtc, ct)
                },
                dailyProgressReports = dprs,
                technicalHandovers = handovers,
                siteSpotChecks = spotChecks,
                materialReceivings,
                momMeetings,
                siteVisits
            };
        }

        private async Task<object> QueryCeoContractsAssetsAndHseComplianceAsync(JsonElement args, CancellationToken ct)
        {
            var (tenantId, _, _) = RequireContext();
            if (!await IsCeoAsync())
            {
                return new { error = "Permission denied: Only the CEO can access cross-module contracts, assets, and HSE compliance analytics.", code = "permission_denied" };
            }

            var queryText = GetStr(args, "query").Trim().ToLowerInvariant();
            var limit = ClampLimit(GetInt(args, "limit", 12));

            var contractsQuery = _db.Contracts.AsNoTracking().Where(c => c.TenantId == tenantId && !c.IsDeleted);
            if (!string.IsNullOrWhiteSpace(queryText))
            {
                contractsQuery = contractsQuery.Where(c =>
                    (c.Title != null && c.Title.ToLower().Contains(queryText)) ||
                    (c.Customer != null && c.Customer.Name != null && c.Customer.Name.ToLower().Contains(queryText)));
            }
            var contracts = await contractsQuery
                .OrderByDescending(c => c.EndDate)
                .Take(limit)
                .Select(c => new
                {
                    c.Id,
                    c.Title,
                    customerName = c.Customer != null ? c.Customer.Name : "",
                    c.ContractValue,
                    c.VisitFrequencyMonths,
                    startDate = c.StartDate.ToString("yyyy-MM-dd"),
                    endDate = c.EndDate.ToString("yyyy-MM-dd"),
                    c.IsActive
                })
                .ToListAsync(ct);

            var assetsQuery = _db.Assets.AsNoTracking().Where(a => a.TenantId == tenantId && !a.IsDeleted);
            if (!string.IsNullOrWhiteSpace(queryText))
            {
                assetsQuery = assetsQuery.Where(a =>
                    (a.Name != null && a.Name.ToLower().Contains(queryText)) ||
                    (a.SerialNumber != null && a.SerialNumber.ToLower().Contains(queryText)) ||
                    (a.Brand != null && a.Brand.ToLower().Contains(queryText)) ||
                    (a.Site != null && a.Site.Name != null && a.Site.Name.ToLower().Contains(queryText)));
            }
            var assets = await assetsQuery
                .OrderByDescending(a => a.Id)
                .Take(limit)
                .Select(a => new
                {
                    a.Id,
                    a.Name,
                    a.SerialNumber,
                    a.Brand,
                    a.Model,
                    status = a.Status.ToString(),
                    siteName = a.Site != null ? a.Site.Name : "",
                    expiryDate = a.ExpiryDate.ToString("yyyy-MM-dd")
                })
                .ToListAsync(ct);

            var toolBoxTalks = await _db.ToolBoxTalks.AsNoTracking()
                .Where(t => t.TenantId == tenantId && !t.IsDeleted)
                .OrderByDescending(t => t.Date)
                .Take(limit)
                .Select(t => new
                {
                    t.Id,
                    t.DocumentNo,
                    date = t.Date.ToString("yyyy-MM-dd"),
                    siteName = t.Site != null ? t.Site.Name : "",
                    t.Subject,
                    t.TbtPerformedBy,
                    t.JobSupervisorName,
                    attendeesCount = t.Attendees.Count
                })
                .ToListAsync(ct);

            var trainings = await _db.TrainingDetails.AsNoTracking()
                .Where(t => t.TenantId == tenantId && !t.IsDeleted)
                .OrderByDescending(t => t.Date)
                .Take(limit)
                .Select(t => new
                {
                    t.Id,
                    date = t.Date.ToString("yyyy-MM-dd"),
                    t.TrainingType,
                    t.TrainerName,
                    t.Location,
                    participantsCount = t.Participants.Count
                })
                .ToListAsync(ct);

            var incidents = await _db.IncidentRecords.AsNoTracking()
                .Where(i => i.TenantId == tenantId && !i.IsDeleted)
                .OrderByDescending(i => i.IssueDate)
                .Take(limit)
                .Select(i => new
                {
                    i.Id,
                    i.Doc,
                    i.Issue,
                    siteName = i.Site != null ? i.Site.Name : "",
                    issueDate = i.IssueDate.ToString("yyyy-MM-dd"),
                    actionItemsCount = i.Items.Count
                })
                .ToListAsync(ct);

            var storeDailyLogs = await _db.StoreDailyLogs.AsNoTracking()
                .Where(s => s.TenantId == tenantId && !s.IsDeleted)
                .OrderByDescending(s => s.Date)
                .Take(limit)
                .Select(s => new
                {
                    s.Id,
                    date = s.Date.ToString("yyyy-MM-dd"),
                    siteName = s.Site != null ? s.Site.Name : "",
                    toolsCount = s.Items.Count,
                    returned = s.TimeIn != null
                })
                .ToListAsync(ct);

            return new
            {
                activeContractsTotalValue = await _db.Contracts.AsNoTracking().Where(c => c.TenantId == tenantId && !c.IsDeleted && c.IsActive).SumAsync(c => (decimal?)c.ContractValue, ct) ?? 0m,
                contracts,
                assets,
                toolBoxTalks,
                safetyTrainings = trainings,
                incidentRecords = incidents,
                storeDailyLogs
            };
        }

        private async Task<object> QueryCeoFullFinancialAndCommercialLedgerAsync(JsonElement args, CancellationToken ct)
        {
            var (tenantId, _, _) = RequireContext();
            if (!await IsCeoAsync())
            {
                return new { error = "Permission denied: Only the CEO can access the full cross-module commercial and financial ledger.", code = "permission_denied" };
            }

            var queryText = GetStr(args, "query").Trim().ToLowerInvariant();
            int days = Math.Clamp(GetInt(args, "days", 180), 1, 1825);
            var sinceUtc = DateTime.UtcNow.AddDays(-days);
            var limit = ClampLimit(GetInt(args, "limit", 12));

            var supplyQuotations = await SafeQueryAsync(() => _db.SupplyQuotations.AsNoTracking()
                .Where(sq => sq.TenantId == tenantId && !sq.IsDeleted &&
                             (string.IsNullOrWhiteSpace(queryText) ||
                              (sq.QuoteNumber != null && sq.QuoteNumber.ToLower().Contains(queryText)) ||
                              (sq.HeaderCompany != null && sq.HeaderCompany.ToLower().Contains(queryText)) ||
                              (sq.QuotationFor != null && sq.QuotationFor.ToLower().Contains(queryText))))
                .OrderByDescending(sq => sq.Id)
                .Take(limit)
                .Select(sq => new
                {
                    sq.Id,
                    QuoteNumber = (string?)sq.QuoteNumber ?? "",
                    quoteDate = sq.QuoteDate.ToString("yyyy-MM-dd"),
                    company = (string?)sq.HeaderCompany ?? "",
                    quotationFor = (string?)sq.QuotationFor ?? "",
                    sq.NetTotal,
                    sq.TaxAmount,
                    sq.GrandTotal,
                    ApprovedBy = (string?)sq.ApprovedBy ?? ""
                })
                .ToListAsync(ct), new());

            var serviceInvoices = await SafeQueryAsync(() => _db.Invoices.AsNoTracking()
                .Where(inv => inv.TenantId == tenantId && !inv.IsDeleted &&
                              (string.IsNullOrWhiteSpace(queryText) ||
                               (inv.InvoiceNumber != null && inv.InvoiceNumber.ToLower().Contains(queryText)) ||
                               (inv.Customer != null && inv.Customer.Name != null && inv.Customer.Name.ToLower().Contains(queryText))))
                .OrderByDescending(inv => inv.Id)
                .Take(limit)
                .Select(inv => new
                {
                    inv.Id,
                    InvoiceNumber = (string?)inv.InvoiceNumber ?? "",
                    customerName = inv.Customer != null ? inv.Customer.Name : "",
                    issueDate = inv.IssueDate.ToString("yyyy-MM-dd"),
                    inv.TotalAmount,
                    inv.AmountPaid,
                    balanceDue = inv.TotalAmount - inv.AmountPaid,
                    status = inv.Status.ToString()
                })
                .ToListAsync(ct), new());

            var bankAccounts = await SafeQueryAsync(() => _db.BankAccounts.AsNoTracking()
                .Where(b => b.TenantId == tenantId && !b.IsDeleted)
                .Select(b => new { b.Id, BankName = (string?)b.BankName ?? "", AccountTitle = (string?)b.AccountTitle ?? "", AccountNumber = (string?)b.AccountNumber ?? "", b.IsDefault })
                .ToListAsync(ct), new());

            var arfExceptions = await SafeQueryAsync(() => _db.ArfExceptionRequests.AsNoTracking()
                .Where(e => e.TenantId == tenantId)
                .OrderByDescending(e => e.Id)
                .Take(limit)
                .Select(e => new { e.Id, EmployeeEmail = (string?)e.EmployeeEmail ?? "", e.RequestedAmount, Reason = (string?)e.Reason ?? "", Status = (string?)e.Status ?? "", e.IsUsed, e.CreatedAt })
                .ToListAsync(ct), new());

            var arfReturnsTotal = await SafeQueryAsync(() => _db.ArfReturns.AsNoTracking()
                .Where(r => r.TenantId == tenantId)
                .SumAsync(r => (decimal?)r.ReturnAmount, ct), 0m) ?? 0m;

            var totalSalesTaxInvoiced = await SafeQueryAsync(() => _db.SalesInvoices.AsNoTracking()
                .Where(si => si.TenantId == tenantId && !si.IsDeleted && (si.InvoiceDate >= sinceUtc || si.UpdatedAt >= sinceUtc))
                .SumAsync(si => (decimal?)si.GrandTotal, ct), 0m) ?? 0m;

            var totalApprovedQuotationsValue = await SafeQueryAsync(() => _db.Quotations.AsNoTracking()
                .Where(q => q.TenantId == tenantId && !q.IsDeleted && q.Status == QuotationStatus.Approved && q.CreatedAt >= sinceUtc)
                .SumAsync(q => (decimal?)q.GrandTotal, ct), 0m) ?? 0m;

            var totalArfReleased = await SafeQueryAsync(() => _db.AmountRequestPayments.AsNoTracking()
                .Where(p => p.TenantId == tenantId)
                .SumAsync(p => (decimal?)p.ReleasedAmount, ct), 0m) ?? 0m;

            var totalPoValue = await SafeQueryAsync(() => _db.PurchaseOrders.AsNoTracking()
                .Where(po => po.TenantId == tenantId && !po.IsDeleted && po.OrderDate >= sinceUtc)
                .SumAsync(po => (decimal?)po.TotalAmount, ct), 0m) ?? 0m;

            var vendorsCount = await SafeQueryAsync(() => _db.Vendors.AsNoTracking().CountAsync(v => v.TenantId == tenantId, ct), 0)
                               + await SafeQueryAsync(() => _db.ProcurementVendors.AsNoTracking().CountAsync(v => v.TenantId == tenantId, ct), 0);

            var stockTransfersCount = await SafeQueryAsync(() => _db.stockTransfers.AsNoTracking().CountAsync(s => s.TenantId == tenantId, ct), 0);
            var stockAdjustmentsCount = await SafeQueryAsync(() => _db.StockAdjustments.AsNoTracking().CountAsync(s => s.TenantId == tenantId, ct), 0);

            return new
            {
                windowDays = days,
                financialSummary = new
                {
                    approvedQuotationsValueInWindow = totalApprovedQuotationsValue,
                    taxSalesInvoicesBilledInWindow = totalSalesTaxInvoiced,
                    purchaseOrdersCommittedInWindow = totalPoValue,
                    totalArfFundsDisbursedAllTime = totalArfReleased,
                    totalArfFundsReturnedAllTime = arfReturnsTotal,
                    pendingCeoArfsCount = await SafeQueryAsync(() => _db.AmountRequestForms.AsNoTracking().CountAsync(a => a.TenantId == tenantId && !a.IsDeleted && a.Status == "PendingCEO", ct), 0),
                    registeredVendorsCount = vendorsCount,
                    stockTransfersCount,
                    stockAdjustmentsCount
                },
                supplyQuotations,
                serviceInvoices,
                bankAccounts,
                arfExceptionRequests = arfExceptions
            };
        }

        private async Task<object> QueryCeoAuditLogsAndSystemHealthAsync(JsonElement args, CancellationToken ct)
        {
            var (tenantId, _, _) = RequireContext();
            if (!await IsCeoAsync())
            {
                return new { error = "Permission denied: Only the CEO can access company-wide ERP audit trails and system health.", code = "permission_denied" };
            }

            var queryText = GetStr(args, "query").Trim().ToLowerInvariant();
            int days = Math.Clamp(GetInt(args, "days", 90), 1, 730);
            var sinceUtc = DateTime.UtcNow.AddDays(-days);
            var limit = Math.Clamp(GetInt(args, "limit", 20), 1, 40);

            var userMap = await _db.Users.AsNoTracking()
                .Where(u => u.TenantId == tenantId)
                .ToDictionaryAsync(u => u.Id, u => !string.IsNullOrWhiteSpace(u.FullName) ? $"{u.FullName} ({u.Email})" : (u.Email ?? u.Id), ct);

            var rawLogs = await SafeQueryAsync(() => _db.AuditLogs.AsNoTracking()
                .Where(a => a.TenantId == tenantId && a.Timestamp >= sinceUtc)
                .OrderByDescending(a => a.Timestamp)
                .Take(250)
                .Select(a => new
                {
                    a.Id,
                    UserId = (string?)a.UserId ?? "",
                    EntityName = (string?)a.EntityName ?? "",
                    a.EntityId,
                    Action = (string?)a.Action ?? "",
                    Details = a.Details ?? "",
                    a.Timestamp
                })
                .ToListAsync(ct), new());

            var enrichedLogs = rawLogs
                .Select(a => new
                {
                    a.Id,
                    user = userMap.TryGetValue(a.UserId, out var uDisplay) ? uDisplay : a.UserId,
                    a.EntityName,
                    a.EntityId,
                    a.Action,
                    details = Truncate(a.Details, 200),
                    timestamp = a.Timestamp.ToString("yyyy-MM-dd HH:mm")
                })
                .Where(a => string.IsNullOrWhiteSpace(queryText) ||
                            a.user.ToLowerInvariant().Contains(queryText) ||
                            a.EntityName.ToLowerInvariant().Contains(queryText) ||
                            a.Action.ToLowerInvariant().Contains(queryText) ||
                            a.details.ToLowerInvariant().Contains(queryText))
                .Take(limit)
                .ToList();

            var topActiveModules = rawLogs
                .GroupBy(a => a.EntityName)
                .OrderByDescending(g => g.Count())
                .Take(10)
                .Select(g => new { module = g.Key, actions = g.Count() })
                .ToList();

            var systemFailures = await SafeQueryAsync(() => _db.SystemFailures.AsNoTracking()
                .Where(f => f.TenantId == tenantId)
                .OrderByDescending(f => f.FailedAt)
                .Take(10)
                .Select(f => new { f.Id, JobName = (string?)f.JobName ?? "", error = Truncate(f.ErrorMessage ?? "", 160), f.RetryCount, failedAt = f.FailedAt.ToString("yyyy-MM-dd HH:mm") })
                .ToListAsync(ct), new());

            var recentSyncs = await SafeQueryAsync(() => _db.SyncLogs.AsNoTracking()
                .Where(s => s.TenantId == tenantId)
                .OrderByDescending(s => s.SyncTime)
                .Take(10)
                .Select(s => new { s.Id, UserFullName = (string?)s.UserFullName ?? "", Role = (string?)s.Role ?? "", s.ItemsPushed, s.ItemsPulled, s.ConflictsResolved, s.ErrorsEncountered, syncTime = s.SyncTime.ToString("yyyy-MM-dd HH:mm") })
                .ToListAsync(ct), new());

            var upcomingMeetings = await SafeQueryAsync(() => _db.SalesMeetingReminders.AsNoTracking()
                .Where(m => m.TenantId == tenantId && m.MeetingDate >= DateTime.UtcNow.AddDays(-7))
                .OrderBy(m => m.MeetingDate)
                .Take(10)
                .Select(m => new { m.Id, SiteName = (string?)m.SiteName ?? "", salesman = m.SalesmanUser != null ? m.SalesmanUser.FullName : m.SalesmanUserId, meetingDate = m.MeetingDate.ToString("yyyy-MM-dd HH:mm") })
                .ToListAsync(ct), new());

            return new
            {
                windowDays = days,
                totalAuditEventsSampled = rawLogs.Count,
                topActiveModules,
                recentAuditLogs = enrichedLogs,
                systemFailures,
                recentOfflineSyncLogs = recentSyncs,
                upcomingSalesMeetings = upcomingMeetings
            };
        }

        // ── ROLE-AWARE PORTAL MODULE TOOLS (SALESMAN, ESTIMATION, ACCOUNTS, ENGINEERING, PROCUREMENT & STAFF) ──

        private async Task<object> QuerySalesPortalVisitsAndCalendarAsync(JsonElement args, CancellationToken ct)
        {
            var (tenantId, userId, _) = RequireContext();
            if (!await CanViewSalesLeadsAsync() && !await CanScheduleSalesMeetingAsync())
            {
                return new { error = "Permission denied: Your role does not have access to the Sales Portal, Site Visits, or Salesman Calendar.", code = "permission_denied" };
            }

            var queryText = GetStr(args, "query").Trim().ToLowerInvariant();
            var limit = ClampLimit(GetInt(args, "limit", 15));

            bool canViewAllLeads = await IsExecutiveAsync() ||
                                   HasAnyRole(Roles.RegionalHead, Roles.Estimation) ||
                                   await HasCapAsync(Capabilities.SalesTeamView) ||
                                   await HasCapAsync(Capabilities.QuotationsApprove);

            var leadsBase = _db.SalesLeads.AsNoTracking().Where(l => l.TenantId == tenantId && !l.IsDeleted);
            if (!canViewAllLeads)
            {
                leadsBase = HasAnyRole(Roles.Salesman)
                    ? leadsBase.Where(l => l.SalesmanUserId == userId)
                    : leadsBase.Where(l => l.AssignedEstimatorId == userId || l.SalesmanUserId == userId);
            }

            int totalLeads = await SafeQueryAsync(() => leadsBase.CountAsync(ct), 0);
            int newLeads = await SafeQueryAsync(() => leadsBase.CountAsync(l => l.Status == LeadStatus.New, ct), 0);
            int inProgressLeads = await SafeQueryAsync(() => leadsBase.CountAsync(l => l.Status == LeadStatus.InProgress, ct), 0);
            int closedLeads = await SafeQueryAsync(() => leadsBase.CountAsync(l => l.Status == LeadStatus.Closed, ct), 0);
            int boqUploadedLeads = await SafeQueryAsync(() => leadsBase.CountAsync(l => (l.BOQFileUrl != null && l.BOQFileUrl != "") || (l.DrawingsFileUrl != null && l.DrawingsFileUrl != ""), ct), 0);
            int convertedToQuoteLeads = await SafeQueryAsync(() => leadsBase.CountAsync(l => l.QuotationId != null, ct), 0);

            var leadsFiltered = leadsBase;
            if (!string.IsNullOrWhiteSpace(queryText))
            {
                leadsFiltered = leadsFiltered.Where(l =>
                    (l.LeadNumber != null && l.LeadNumber.ToLower().Contains(queryText)) ||
                    (l.Notes != null && l.Notes.ToLower().Contains(queryText)) ||
                    (l.Customer != null && ((l.Customer.CompanyName != null && l.Customer.CompanyName.ToLower().Contains(queryText)) || (l.Customer.Name != null && l.Customer.Name.ToLower().Contains(queryText)))) ||
                    (l.Site != null && l.Site.Name != null && l.Site.Name.ToLower().Contains(queryText)));
            }

            var recentLeads = await SafeQueryAsync(() => leadsFiltered
                .OrderByDescending(l => l.Id)
                .Take(limit)
                .Select(l => new
                {
                    id = l.Id,
                    leadNumber = (string?)l.LeadNumber ?? "",
                    status = l.Status.ToString(),
                    customerName = l.Customer != null
                        ? (!string.IsNullOrEmpty(l.Customer.CompanyName) ? l.Customer.CompanyName : l.Customer.Name)
                        : "Unknown",
                    siteName = l.Site != null ? l.Site.Name : "",
                    salesmanName = l.SalesmanUser != null ? l.SalesmanUser.FullName : "",
                    assignedEstimator = l.AssignedEstimator != null ? l.AssignedEstimator.FullName : null,
                    hasBoqOrDrawings = !string.IsNullOrEmpty(l.BOQFileUrl) || !string.IsNullOrEmpty(l.DrawingsFileUrl),
                    quotationId = l.QuotationId,
                    quoteNumber = l.Quotation != null ? l.Quotation.QuoteNumber : null,
                    quoteTotal = l.Quotation != null ? (decimal?)l.Quotation.GrandTotal : null,
                    visitCount = l.SiteVisits.Count(v => !v.IsDeleted),
                    notes = Truncate(l.Notes ?? "", 180),
                    createdAt = l.CreatedAt.ToString("yyyy-MM-dd")
                })
                .ToListAsync(ct), new());

            var visitsBase = _db.SiteVisits.AsNoTracking().Where(v => v.TenantId == tenantId && !v.IsDeleted);
            if (!canViewAllLeads)
            {
                visitsBase = visitsBase.Where(v => v.SalesLead != null && v.SalesLead.SalesmanUserId == userId);
            }
            if (!string.IsNullOrWhiteSpace(queryText))
            {
                visitsBase = visitsBase.Where(v =>
                    (v.MeetingNotes != null && v.MeetingNotes.ToLower().Contains(queryText)) ||
                    (v.SalesLead != null && v.SalesLead.LeadNumber != null && v.SalesLead.LeadNumber.ToLower().Contains(queryText)) ||
                    (v.SalesLead != null && v.SalesLead.Customer != null && v.SalesLead.Customer.Name != null && v.SalesLead.Customer.Name.ToLower().Contains(queryText)));
            }

            int totalVisits = await SafeQueryAsync(() => visitsBase.CountAsync(ct), 0);
            var siteVisits = await SafeQueryAsync(() => visitsBase
                .OrderByDescending(v => v.Id)
                .Take(limit)
                .Select(v => new
                {
                    id = v.Id,
                    visitNumber = v.VisitNumber,
                    leadNumber = v.SalesLead != null ? ((string?)v.SalesLead.LeadNumber ?? "") : "",
                    customerName = v.SalesLead != null && v.SalesLead.Customer != null ? v.SalesLead.Customer.Name : "",
                    siteName = v.SalesLead != null && v.SalesLead.Site != null ? v.SalesLead.Site.Name : "",
                    salesmanName = v.SalesLead != null && v.SalesLead.SalesmanUser != null ? v.SalesLead.SalesmanUser.FullName : "",
                    checkIn = v.StartTime != null ? v.StartTime.Value.ToString("yyyy-MM-dd HH:mm") : null,
                    checkOut = v.EndTime != null ? v.EndTime.Value.ToString("yyyy-MM-dd HH:mm") : null,
                    hasGpsLocation = v.StartLatitude != null,
                    photosCount = v.Photos.Count,
                    meetingNotes = Truncate(v.MeetingNotes ?? "", 220),
                    date = v.CreatedAt.ToString("yyyy-MM-dd")
                })
                .ToListAsync(ct), new());

            bool canViewTeamCalendar = await IsExecutiveAsync() || await HasCapAsync(Capabilities.SalesTeamView);
            var calendarBase = _db.SalesMeetingReminders.AsNoTracking().Where(m => m.TenantId == tenantId);
            if (!canViewTeamCalendar)
            {
                calendarBase = calendarBase.Where(m => m.SalesmanUserId == userId);
            }
            if (!string.IsNullOrWhiteSpace(queryText))
            {
                calendarBase = calendarBase.Where(m => m.SiteName != null && m.SiteName.ToLower().Contains(queryText));
            }

            var upcomingCalendarMeetings = await SafeQueryAsync(() => calendarBase
                .Where(m => m.MeetingDate >= DateTime.UtcNow.AddDays(-1))
                .OrderBy(m => m.MeetingDate)
                .Take(limit)
                .Select(m => new
                {
                    id = m.Id,
                    siteOrClientName = (string?)m.SiteName ?? "",
                    meetingDate = m.MeetingDate.ToString(m.IsTimeIncluded ? "yyyy-MM-dd HH:mm" : "yyyy-MM-dd"),
                    salesman = m.SalesmanUser != null ? m.SalesmanUser.FullName : m.SalesmanUserId,
                    acknowledged = m.IsPopupAcknowledged
                })
                .ToListAsync(ct), new());

            decimal ownPipelineTotal = 0m;
            decimal ownApprovedTotal = 0m;
            if (await CanAccessQuotationsModuleAsync())
            {
                var qScope = _db.Quotations.AsNoTracking().Where(q => q.TenantId == tenantId && !q.IsDeleted);
                if (!await CanViewAllQuotationsAsync())
                {
                    var myLeadQuoteIds = await SafeQueryAsync(() => _db.SalesLeads.AsNoTracking()
                        .Where(l => l.TenantId == tenantId && !l.IsDeleted && l.SalesmanUserId == userId && l.QuotationId != null)
                        .Select(l => l.QuotationId!.Value)
                        .ToListAsync(ct), new List<int>());
                    qScope = qScope.Where(q => q.CreatedByUserId == userId || myLeadQuoteIds.Contains(q.Id));
                }
                ownPipelineTotal = await SafeQueryAsync(() => qScope.SumAsync(q => (decimal?)q.GrandTotal, ct), 0m) ?? 0m;
                ownApprovedTotal = await SafeQueryAsync(() => qScope.Where(q => q.Status == QuotationStatus.Approved).SumAsync(q => (decimal?)q.GrandTotal, ct), 0m) ?? 0m;
            }

            return new
            {
                salesDashboardMetrics = new
                {
                    totalLeads,
                    newLeads,
                    inProgressLeads,
                    closedLeads,
                    boqOrDrawingsUploadedLeads = boqUploadedLeads,
                    convertedToQuotationLeads = convertedToQuoteLeads,
                    totalSiteVisitsLogged = totalVisits,
                    upcomingMeetingsCount = upcomingCalendarMeetings.Count,
                    quotedPipelineValue = ownPipelineTotal,
                    approvedQuotationsValue = ownApprovedTotal
                },
                salesLeads = recentLeads,
                siteVisits,
                upcomingCalendarMeetings
            };
        }

        private async Task<object> QueryArfReturnsAndExpenseSettlementAsync(JsonElement args, CancellationToken ct)
        {
            var (tenantId, _, userEmail) = RequireContext();
            var queryText = GetStr(args, "query").Trim().ToLowerInvariant();
            var limit = ClampLimit(GetInt(args, "limit", 15));
            bool canAllFin = await CanViewAllFinanceAsync();

            var returnsQuery = _db.ArfReturns.AsNoTracking().Where(r => r.TenantId == tenantId);
            if (!canAllFin)
            {
                returnsQuery = string.IsNullOrWhiteSpace(userEmail)
                    ? returnsQuery.Where(_ => false)
                    : returnsQuery.Where(r =>
                        (r.ReturnedByEmail != null && r.ReturnedByEmail.ToLower() == userEmail) ||
                        (r.AmountRequestForm != null && r.AmountRequestForm.EmployeeEmail != null && r.AmountRequestForm.EmployeeEmail.ToLower() == userEmail));
            }
            if (!string.IsNullOrWhiteSpace(queryText))
            {
                returnsQuery = returnsQuery.Where(r =>
                    (r.Details != null && r.Details.ToLower().Contains(queryText)) ||
                    (r.ReturnedByEmail != null && r.ReturnedByEmail.ToLower().Contains(queryText)) ||
                    (r.AmountRequestForm != null && r.AmountRequestForm.ArfNumber != null && r.AmountRequestForm.ArfNumber.ToLower().Contains(queryText)));
            }

            var arfReturns = await SafeQueryAsync(() => returnsQuery
                .OrderByDescending(r => r.ReturnDate)
                .Take(limit)
                .Select(r => new
                {
                    id = r.Id,
                    arfId = r.AmountRequestFormId,
                    arfNumber = r.AmountRequestForm != null ? ((string?)r.AmountRequestForm.ArfNumber ?? "") : "",
                    returnAmount = r.ReturnAmount,
                    returnedByEmail = (string?)r.ReturnedByEmail ?? "",
                    details = Truncate(r.Details ?? "", 160),
                    isDebt = r.IsDebt,
                    returnDate = r.ReturnDate.ToString("yyyy-MM-dd")
                })
                .ToListAsync(ct), new());

            // Pending Expense Uploads / Unsettled Released ARFs
            var releasedArfsQuery = _db.AmountRequestForms.AsNoTracking()
                .Where(a => a.TenantId == tenantId && !a.IsDeleted && a.Status != null && a.Status.ToLower().Contains("released"));
            if (!canAllFin)
            {
                releasedArfsQuery = string.IsNullOrWhiteSpace(userEmail)
                    ? releasedArfsQuery.Where(_ => false)
                    : releasedArfsQuery.Where(a => a.EmployeeEmail != null && a.EmployeeEmail.ToLower() == userEmail);
            }

            var releasedArfs = await SafeQueryAsync(() => releasedArfsQuery
                .OrderByDescending(a => a.CreatedAt)
                .Take(25)
                .Select(a => new
                {
                    a.Id,
                    arfNumber = (string?)a.ArfNumber ?? "",
                    employeeName = (string?)a.EmployeeName ?? "",
                    employeeEmail = (string?)a.EmployeeEmail ?? "",
                    purpose = (string?)a.PurposeOfAdvance ?? "",
                    releasedAmount = a.AccountsReleasedAmount ?? (a.Payments.Sum(p => (decimal?)p.ReleasedAmount) ?? a.AdvanceRequested),
                    returnedAmount = a.Returns.Sum(r => (decimal?)r.ReturnAmount) ?? 0m
                })
                .ToListAsync(ct), new());

            var releasedArfIds = releasedArfs.Select(a => a.Id).ToList();
            var expenseByArf = releasedArfIds.Count == 0
                ? new Dictionary<int, decimal>()
                : (await SafeQueryAsync(() => _db.Expenses.AsNoTracking()
                    .Where(e => e.TenantId == tenantId && !e.IsDeleted && e.AmountRequestFormId != null && releasedArfIds.Contains(e.AmountRequestFormId.Value) && e.Status != "Rejected")
                    .Select(e => new
                    {
                        ArfId = e.AmountRequestFormId!.Value,
                        Total = e.Items.Sum(i => (decimal?)i.Amount) ?? 0m
                    })
                    .ToListAsync(ct), new()))
                    .GroupBy(x => x.ArfId)
                    .ToDictionary(g => g.Key, g => g.Sum(x => x.Total));

            var pendingExpenseUploads = releasedArfs
                .Select(a =>
                {
                    expenseByArf.TryGetValue(a.Id, out var expTotal);
                    decimal unsettled = Math.Max(0m, a.releasedAmount - expTotal - a.returnedAmount);
                    return new
                    {
                        arfId = a.Id,
                        a.arfNumber,
                        a.employeeName,
                        a.purpose,
                        a.releasedAmount,
                        submittedExpenses = expTotal,
                        a.returnedAmount,
                        unsettledBalanceNeedingReceipts = unsettled
                    };
                })
                .Where(x => x.unsettledBalanceNeedingReceipts > 0m)
                .Take(limit)
                .ToList();

            object? supplyQuotations = null;
            if (await IsExecutiveAsync() || await HasCapAsync(Capabilities.SupplyQuotationsAccess) || canAllFin)
            {
                supplyQuotations = await SafeQueryAsync(() => _db.SupplyQuotations.AsNoTracking()
                    .Where(sq => sq.TenantId == tenantId && !sq.IsDeleted &&
                                 (string.IsNullOrWhiteSpace(queryText) ||
                                  (sq.QuoteNumber != null && sq.QuoteNumber.ToLower().Contains(queryText)) ||
                                  (sq.HeaderCompany != null && sq.HeaderCompany.ToLower().Contains(queryText)) ||
                                  (sq.QuotationFor != null && sq.QuotationFor.ToLower().Contains(queryText))))
                    .OrderByDescending(sq => sq.Id)
                    .Take(limit)
                    .Select(sq => new
                    {
                        sq.Id,
                        quoteNumber = (string?)sq.QuoteNumber ?? "",
                        company = (string?)sq.HeaderCompany ?? "",
                        quotationFor = (string?)sq.QuotationFor ?? "",
                        sq.NetTotal,
                        sq.TaxAmount,
                        sq.GrandTotal,
                        quoteDate = sq.QuoteDate.ToString("yyyy-MM-dd")
                    })
                    .ToListAsync(ct), new());
            }

            object? hrmVouchers = null;
            if (canAllFin)
            {
                hrmVouchers = await SafeQueryAsync(() => _db.HrmFinancialVouchers.AsNoTracking()
                    .Where(v => v.TenantId == tenantId && !v.IsDeleted)
                    .OrderByDescending(v => v.Id)
                    .Take(10)
                    .Select(v => new
                    {
                        v.Id,
                        voucherNumber = (string?)v.VoucherNumber ?? "",
                        eventType = (string?)v.EventType ?? "",
                        v.GrossAmount,
                        v.NetPayableAmount,
                        paymentStatus = (string?)v.PaymentStatus ?? ""
                    })
                    .ToListAsync(ct), new());
            }

            return new
            {
                scope = canAllFin ? "Company-Wide Accounts & Auditor Scope" : "Your Personal ARFs, Returns & Expense Uploads",
                totalReturnedAmount = arfReturns.Sum(r => r.returnAmount),
                unsettledArfsCount = pendingExpenseUploads.Count,
                totalUnsettledBalance = pendingExpenseUploads.Sum(x => x.unsettledBalanceNeedingReceipts),
                arfReturns,
                pendingExpenseUploads,
                supplyQuotations,
                enterpriseHrmVouchers = hrmVouchers
            };
        }

        private async Task<object> QueryStaffFormsAndVehicleTravelAsync(JsonElement args, CancellationToken ct)
        {
            var (tenantId, userId, _) = RequireContext();
            var queryText = GetStr(args, "query").Trim().ToLowerInvariant();
            var limit = ClampLimit(GetInt(args, "limit", 15));

            bool canViewTeamForms = await IsExecutiveAsync() ||
                                    HasAnyRole(Roles.AccountsHead, Roles.RegionalHead, Roles.SiteSupervisor);

            var appQuery = _db.ApplicationForms.AsNoTracking().Where(a => a.TenantId == tenantId && !a.IsDeleted);
            var travelQuery = _db.VehicleTravelForms.AsNoTracking().Where(v => v.TenantId == tenantId && !v.IsDeleted);

            if (!canViewTeamForms)
            {
                appQuery = appQuery.Where(a => a.CreatedByUserId == userId);
                travelQuery = travelQuery.Where(v => v.CreatedByUserId == userId);
            }

            if (!string.IsNullOrWhiteSpace(queryText))
            {
                appQuery = appQuery.Where(a =>
                    (a.ApplicantName != null && a.ApplicantName.ToLower().Contains(queryText)) ||
                    (a.Subject != null && a.Subject.ToLower().Contains(queryText)) ||
                    (a.Status != null && a.Status.ToLower().Contains(queryText)));

                travelQuery = travelQuery.Where(v =>
                    (v.EmployeeName != null && v.EmployeeName.ToLower().Contains(queryText)) ||
                    (v.VehicleName != null && v.VehicleName.ToLower().Contains(queryText)) ||
                    (v.RegistrationNumber != null && v.RegistrationNumber.ToLower().Contains(queryText)) ||
                    (v.Status != null && v.Status.ToLower().Contains(queryText)));
            }

            var applicationForms = await SafeQueryAsync(() => appQuery
                .OrderByDescending(a => a.Id)
                .Take(limit)
                .Select(a => new
                {
                    id = a.Id,
                    applicantName = (string?)a.ApplicantName ?? "",
                    designation = (string?)a.Designation ?? "",
                    subject = (string?)a.Subject ?? "",
                    status = (string?)a.Status ?? "",
                    applicationDate = a.ApplicationDate.ToString("yyyy-MM-dd")
                })
                .ToListAsync(ct), new());

            var vehicleTravelForms = await SafeQueryAsync(() => travelQuery
                .OrderByDescending(v => v.Id)
                .Take(limit)
                .Select(v => new
                {
                    id = v.Id,
                    employeeName = (string?)v.EmployeeName ?? "",
                    vehicleName = (string?)v.VehicleName ?? "",
                    registrationNumber = (string?)v.RegistrationNumber ?? "",
                    startReading = v.StartReading,
                    endReading = v.EndReading,
                    kmTraveled = v.EndReading > v.StartReading ? v.EndReading - v.StartReading : 0,
                    status = (string?)v.Status ?? "",
                    date = v.CurrentDate.ToString("yyyy-MM-dd")
                })
                .ToListAsync(ct), new());

            return new
            {
                scope = canViewTeamForms ? "Department / Company Staff Forms" : "Your Personal Application & Travel Forms",
                applicationFormsCount = applicationForms.Count,
                vehicleTravelFormsCount = vehicleTravelForms.Count,
                totalKmLogged = Math.Round(vehicleTravelForms.Sum(v => v.kmTraveled), 1),
                applicationForms,
                vehicleTravelForms
            };
        }

        private async Task<object> QueryRoleProjectsContractsAndStoreLogsAsync(JsonElement args, CancellationToken ct)
        {
            var (tenantId, userId, _) = RequireContext();
            if (!await CanAccessRoleProjectsContractsOrStoreAsync())
            {
                return new { error = "Permission denied: Your role does not have access to contracts, project engineering documents, or store/vendor logs.", code = "permission_denied" };
            }

            var queryText = GetStr(args, "query").Trim().ToLowerInvariant();
            var limit = ClampLimit(GetInt(args, "limit", 12));
            bool isExec = await IsExecutiveAsync();

            object? contracts = null;
            if (isExec || HasAnyRole(Roles.Engineer))
            {
                contracts = await SafeQueryAsync(() => _db.Contracts.AsNoTracking()
                    .Where(c => c.TenantId == tenantId && !c.IsDeleted &&
                                (string.IsNullOrWhiteSpace(queryText) ||
                                 (c.Title != null && c.Title.ToLower().Contains(queryText)) ||
                                 (c.Customer != null && c.Customer.Name != null && c.Customer.Name.ToLower().Contains(queryText))))
                    .OrderByDescending(c => c.EndDate)
                    .Take(limit)
                    .Select(c => new
                    {
                        c.Id,
                        title = (string?)c.Title ?? "",
                        customerName = c.Customer != null ? c.Customer.Name : "",
                        c.ContractValue,
                        c.VisitFrequencyMonths,
                        startDate = c.StartDate.ToString("yyyy-MM-dd"),
                        endDate = c.EndDate.ToString("yyyy-MM-dd"),
                        c.IsActive
                    })
                    .ToListAsync(ct), new());
            }

            object? dprs = null;
            if (isExec || HasAnyRole(Roles.Engineer, Roles.SiteSupervisor, Roles.RegionalHead))
            {
                var dq = _db.DailyProgressReports.AsNoTracking().Where(d => d.TenantId == tenantId && !d.IsDeleted);
                if (!isExec && !HasAnyRole(Roles.RegionalHead))
                    dq = dq.Where(d => d.CreatedByUserId == userId);
                dprs = await SafeQueryAsync(() => dq
                    .OrderByDescending(d => d.Date)
                    .Take(limit)
                    .Select(d => new
                    {
                        d.Id,
                        date = d.Date.ToString("yyyy-MM-dd"),
                        siteName = d.Site != null ? d.Site.Name : "",
                        siteInCharge = (string?)d.SiteInCharge ?? "",
                        d.TotalWorkers,
                        nextDayPlan = Truncate(d.NextDayActivityPlan ?? "", 160)
                    })
                    .ToListAsync(ct), new());
            }

            object? storeLogs = null;
            object? vendors = null;
            if (isExec || HasAnyRole(Roles.ProcurementHead, Roles.ProcurementExecutive, Roles.SiteSupervisor))
            {
                storeLogs = await SafeQueryAsync(() => _db.StoreDailyLogs.AsNoTracking()
                    .Where(s => s.TenantId == tenantId && !s.IsDeleted)
                    .OrderByDescending(s => s.Date)
                    .Take(limit)
                    .Select(s => new
                    {
                        s.Id,
                        date = s.Date.ToString("yyyy-MM-dd"),
                        siteName = s.Site != null ? s.Site.Name : "",
                        toolsCount = s.Items.Count,
                        returned = s.TimeIn != null
                    })
                    .ToListAsync(ct), new());

                vendors = await SafeQueryAsync(() => _db.ProcurementVendors.AsNoTracking()
                    .Where(v => v.TenantId == tenantId &&
                                (string.IsNullOrWhiteSpace(queryText) || (v.VendorName != null && v.VendorName.ToLower().Contains(queryText))))
                    .OrderByDescending(v => v.Id)
                    .Take(limit)
                    .Select(v => new { v.Id, name = (string?)v.VendorName ?? "", contact = (string?)v.ContactNumber ?? "", city = (string?)v.CityName ?? "" })
                    .ToListAsync(ct), new());
            }

            return new
            {
                contracts,
                dailyProgressReports = dprs,
                storeDailyToolLogs = storeLogs,
                procurementVendors = vendors
            };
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

        private async Task<object> ProposeCreateSalesLeadAsync(JsonElement args, CancellationToken ct)
        {
            var (tenantId, userId, _) = RequireContext();
            if (!await CanCreateSalesLeadAsync())
            {
                return new { error = "Permission denied: Your role does not have permission to create sales leads.", code = "permission_denied" };
            }

            var customerName = GetStr(args, "customerName").Trim();
            if (string.IsNullOrWhiteSpace(customerName))
                customerName = GetStr(args, "companyName").Trim();
            if (string.IsNullOrWhiteSpace(customerName))
                return new { error = "customerName is required to create a sales lead." };

            var siteName = GetStr(args, "siteName").Trim();
            var city = GetStr(args, "city").Trim();
            var contactPhone = GetStr(args, "phone").Trim();
            var notes = GetStr(args, "notes").Trim();

            var payload = new
            {
                customerName,
                siteName = string.IsNullOrWhiteSpace(siteName) ? $"{customerName} Main Site" : siteName,
                city,
                phone = contactPhone,
                notes
            };

            var summary = string.IsNullOrWhiteSpace(siteName)
                ? $"Create sales lead for '{customerName}'"
                : $"Create sales lead for '{customerName}' ({siteName})";

            return await SavePendingProposalAsync(tenantId, userId, "CREATE_SALES_LEAD", summary, payload, ct);
        }

        private async Task<object> ProposeScheduleSalesMeetingAsync(JsonElement args, CancellationToken ct)
        {
            var (tenantId, userId, _) = RequireContext();
            if (!await CanScheduleSalesMeetingAsync())
            {
                return new { error = "Permission denied: Your role does not have access to the Salesman Calendar.", code = "permission_denied" };
            }

            var siteName = GetStr(args, "siteOrClientName").Trim();
            if (string.IsNullOrWhiteSpace(siteName))
                siteName = GetStr(args, "siteName").Trim();
            if (string.IsNullOrWhiteSpace(siteName))
                return new { error = "siteOrClientName is required to schedule a meeting." };

            var meetingDateRaw = GetStr(args, "meetingDate").Trim();
            DateTime meetingDate = DateTime.UtcNow.AddDays(1);
            bool hasTime = false;
            if (!string.IsNullOrWhiteSpace(meetingDateRaw) &&
                DateTime.TryParse(meetingDateRaw, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var parsed))
            {
                meetingDate = parsed;
                hasTime = meetingDateRaw.Contains(':');
            }

            var payload = new
            {
                siteName,
                meetingDate = meetingDate.ToString("O"),
                isTimeIncluded = hasTime
            };

            var summary = $"Schedule client meeting: '{Truncate(siteName, 140)}' on {meetingDate:yyyy-MM-dd}{(hasTime ? $" {meetingDate:HH:mm}" : "")}";
            return await SavePendingProposalAsync(tenantId, userId, "SCHEDULE_SALES_MEETING", summary, payload, ct);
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
                    "CREATE_SALES_LEAD" => await ExecuteCreateSalesLeadAsync(tenantId, userId, payload, ct),
                    "SCHEDULE_SALES_MEETING" => await ExecuteScheduleSalesMeetingAsync(tenantId, userId, payload, ct),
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

        private async Task<object> ExecuteCreateSalesLeadAsync(int tenantId, string userId, JsonElement payload, CancellationToken ct)
        {
            if (!await CanCreateSalesLeadAsync())
                throw new UnauthorizedAccessException("Permission denied to create sales leads.");

            var customerName = GetStr(payload, "customerName").Trim();
            if (string.IsNullOrWhiteSpace(customerName))
                throw new InvalidOperationException("customerName is required.");

            var siteName = GetStr(payload, "siteName").Trim();
            if (string.IsNullOrWhiteSpace(siteName))
                siteName = $"{customerName} Main Site";
            var city = GetStr(payload, "city").Trim();
            var phone = GetStr(payload, "phone").Trim();
            var notes = GetStr(payload, "notes").Trim();

            Customer? customer = null;
            if (await CanViewAllCustomersAsync())
            {
                customer = await _db.Customers
                    .FirstOrDefaultAsync(c => c.TenantId == tenantId && !c.IsDeleted &&
                                              ((c.CompanyName != null && c.CompanyName.ToLower() == customerName.ToLower()) ||
                                               (c.Name != null && c.Name.ToLower() == customerName.ToLower())), ct);
            }
            else
            {
                var (myCustIds, _) = await GetSalesmanVisibleCustomerAndSiteIdsAsync(tenantId, userId, ct);
                if (myCustIds.Count > 0)
                {
                    customer = await _db.Customers
                        .FirstOrDefaultAsync(c => c.TenantId == tenantId && !c.IsDeleted && myCustIds.Contains(c.Id) &&
                                                  ((c.CompanyName != null && c.CompanyName.ToLower() == customerName.ToLower()) ||
                                                   (c.Name != null && c.Name.ToLower() == customerName.ToLower())), ct);
                }
            }

            if (customer == null)
            {
                customer = new Customer
                {
                    TenantId = tenantId,
                    Name = customerName,
                    CompanyName = customerName,
                    Phone = phone,
                    Address = city,
                    SiteName = Truncate(siteName, 100),
                    IsProspect = true,
                    UpdatedAt = DateTime.UtcNow
                };
                _db.Customers.Add(customer);
                await _db.SaveChangesAsync(ct);
            }

            var site = await _db.Sites
                .FirstOrDefaultAsync(s => s.TenantId == tenantId && !s.IsDeleted && s.CustomerId == customer.Id, ct);
            if (site == null)
            {
                site = new Site
                {
                    TenantId = tenantId,
                    CustomerId = customer.Id,
                    Name = siteName,
                    City = string.IsNullOrWhiteSpace(city) ? "Head Office" : city,
                    Address = string.IsNullOrWhiteSpace(city) ? siteName : city
                };
                _db.Sites.Add(site);
                await _db.SaveChangesAsync(ct);
            }

            var seq = await _docNumbers.NextAsync(tenantId, "SALES_LEAD", "", async () =>
                (long)(await _db.SalesLeads.MaxAsync(l => (int?)l.Id, ct) ?? 0));
            var leadNumber = $"LD-{DateTime.UtcNow:yyyy}-{seq:D4}";

            var lead = new SalesLead
            {
                TenantId = tenantId,
                LeadNumber = leadNumber,
                CustomerId = customer.Id,
                SiteId = site.Id,
                SalesmanUserId = userId,
                Status = LeadStatus.New,
                Notes = notes,
                CreatedAt = DateTime.UtcNow,
                UpdatedAt = DateTime.UtcNow
            };
            _db.SalesLeads.Add(lead);
            await _db.SaveChangesAsync(ct);

            if (!string.IsNullOrWhiteSpace(notes))
            {
                _db.SiteVisits.Add(new SiteVisit
                {
                    TenantId = tenantId,
                    SalesLeadId = lead.Id,
                    VisitNumber = 1,
                    StartTime = DateTime.UtcNow,
                    MeetingNotes = notes,
                    CreatedAt = DateTime.UtcNow,
                    UpdatedAt = DateTime.UtcNow
                });
                await _db.SaveChangesAsync(ct);
            }

            return new
            {
                id = lead.Id,
                customerId = customer.Id,
                number = leadNumber,
                title = $"{leadNumber} · {customerName}",
                path = "/sales/my-dashboard"
            };
        }

        private async Task<object> ExecuteScheduleSalesMeetingAsync(int tenantId, string userId, JsonElement payload, CancellationToken ct)
        {
            if (!await CanScheduleSalesMeetingAsync())
                throw new UnauthorizedAccessException("Permission denied to schedule calendar meetings.");

            var siteName = GetStr(payload, "siteName").Trim();
            if (string.IsNullOrWhiteSpace(siteName))
                throw new InvalidOperationException("siteName is required.");

            var rawDate = GetStr(payload, "meetingDate").Trim();
            DateTime meetingDate = DateTime.UtcNow.AddDays(1);
            if (!string.IsNullOrWhiteSpace(rawDate) &&
                DateTime.TryParse(rawDate, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var parsed))
            {
                meetingDate = parsed;
            }
            bool isTimeIncluded = GetBool(payload, "isTimeIncluded");

            var reminder = new SalesMeetingReminder
            {
                TenantId = tenantId,
                SalesmanUserId = userId,
                SiteName = Truncate(siteName, 250),
                MeetingDate = meetingDate,
                IsTimeIncluded = isTimeIncluded,
                CreatedAt = DateTime.UtcNow
            };
            _db.SalesMeetingReminders.Add(reminder);
            await _db.SaveChangesAsync(ct);

            return new
            {
                id = reminder.Id,
                number = meetingDate.ToString("yyyy-MM-dd"),
                title = reminder.SiteName,
                path = "/sales/calendar"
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
            "query_sales_portal_visits_and_calendar" => "Queried Sales Portal KPIs, site visits & calendar meetings",
            "query_arf_returns_and_expense_settlement" => "Checked ARF returns & pending expense receipt uploads",
            "query_staff_forms_and_vehicle_travel" => "Queried application forms & vehicle travel logs",
            "query_role_projects_contracts_and_store_logs" => "Queried contracts, site DPRs, store tool logs & vendors",
            "query_procurement_and_pos" => "Queried procurement requisitions & purchase orders",
            "query_cheques_and_treasury" => "Checked cheque ledger & treasury balances",
            "query_ceo_worker_and_team_performance" => "Analyzed 360° worker & team performance across all ERP modules",
            "query_ceo_hr_employees_and_payroll" => "Queried HR directory, users, payroll, HRM vouchers & staff forms",
            "query_ceo_projects_dpr_and_site_execution" => "Queried project DPRs, site visits, handovers, spot checks & MOMs",
            "query_ceo_contracts_assets_and_hse_compliance" => "Queried AMCs, installed assets, HSE toolbox talks, trainings & incidents",
            "query_ceo_full_financial_and_commercial_ledger" => "Queried full CEO commercial, receivables, payables & treasury ledger",
            "query_ceo_audit_logs_and_system_health" => "Queried ERP audit trails, user activity & system health",
            "propose_create_customer" => "Prepared new customer proposal",
            "propose_create_sales_lead" => "Prepared new sales lead proposal",
            "propose_schedule_sales_meeting" => "Prepared calendar meeting reminder",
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
                "Searches sales leads and BOQ/drawing submittals visible to the current user.",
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
                "query_sales_portal_visits_and_calendar",
                "Queries the user's Sales Dashboard KPIs (pipeline value, lead counts, BOQs, conversions), Sales Leads, GPS Site Visits & Meeting Notes timeline, and Salesman Calendar upcoming client meetings.",
                new
                {
                    type = "object",
                    properties = new
                    {
                        query = new { type = "string", description = "Optional client, site, lead number, or meeting note filter" },
                        limit = new { type = "integer", description = "Max rows per section (default 15)" }
                    }
                }
            ),
            (
                "query_arf_returns_and_expense_settlement",
                "Queries ARF Returns (cash refunds), Pending Expense Uploads (unsettled released ARFs needing expense receipts), Supply Quotations (if permitted), and Enterprise HRM Vouchers (for Accounts/Executive). Strictly scoped to own records for Salesman and non-finance staff.",
                new
                {
                    type = "object",
                    properties = new
                    {
                        query = new { type = "string", description = "Optional ARF number, quote number, or keyword filter" },
                        limit = new { type = "integer", description = "Max rows per section (default 15)" }
                    }
                }
            ),
            (
                "query_staff_forms_and_vehicle_travel",
                "Queries Application Forms (leave & HR requests) and Vehicle Travel Forms (fleet trips & km odometer mileage) scoped to the current user's role permissions.",
                new
                {
                    type = "object",
                    properties = new
                    {
                        query = new { type = "string", description = "Optional subject, vehicle, registration number, or status filter" },
                        limit = new { type = "integer", description = "Max rows per section (default 15)" }
                    }
                }
            ),
            (
                "query_role_projects_contracts_and_store_logs",
                "Queries role-assigned Preventive Maintenance Contracts / AMCs, Daily Progress Reports (DPRs), Daily Store Tool Logs, and Procurement Vendors.",
                new
                {
                    type = "object",
                    properties = new
                    {
                        query = new { type = "string", description = "Optional customer, site, contract, or vendor filter" },
                        limit = new { type = "integer", description = "Max rows per section (default 12)" }
                    }
                }
            ),
            (
                "propose_create_sales_lead",
                "Creates a pending confirmation proposal to add a new Sales Lead (and initial client/site visit note) in the Salesman Portal.",
                new
                {
                    type = "object",
                    properties = new
                    {
                        customerName = new { type = "string", description = "Client / company name" },
                        siteName = new { type = "string", description = "Project or facility site name" },
                        city = new { type = "string", description = "City" },
                        phone = new { type = "string", description = "Contact phone number" },
                        notes = new { type = "string", description = "Initial requirement, inquiry scope, or site visit meeting notes" }
                    },
                    required = new[] { "customerName" }
                }
            ),
            (
                "propose_schedule_sales_meeting",
                "Creates a pending confirmation proposal to schedule a client visit or meeting reminder on the Salesman Calendar.",
                new
                {
                    type = "object",
                    properties = new
                    {
                        siteOrClientName = new { type = "string", description = "Client or site name and meeting topic" },
                        meetingDate = new { type = "string", description = "ISO-8601 date or date-time (e.g. 2027-01-05T11:00:00Z)" }
                    },
                    required = new[] { "siteOrClientName" }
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
            ),
            (
                "query_ceo_worker_and_team_performance",
                "CEO ONLY: Evaluates and ranks every worker, technician, engineer, estimator, salesman, supervisor, procurement, and accounts staff member across ALL ERP modules over a time period (default last 6 months) — aggregating completed work orders, logged field hours, DPR site reports, on-site DPR attendance days, quotations created & won/approved revenue, supply quotations, sales leads, BOQ submittals, client site visits, technical handovers, site spot checks, material receivings, MOM meetings, safety toolbox talks, procurement requests, tax sales invoices, vehicle travel logs, and verified audit actions.",
                new
                {
                    type = "object",
                    properties = new
                    {
                        months = new { type = "integer", description = "Lookback period in months (default 6; e.g. 1, 3, 6, 12)" },
                        days = new { type = "integer", description = "Optional exact lookback in days (overrides months if > 0)" },
                        query = new { type = "string", description = "Optional filter by worker name, email, role, or department" },
                        limit = new { type = "integer", description = "Max ranked workers to return (default 15)" }
                    }
                }
            ),
            (
                "query_ceo_hr_employees_and_payroll",
                "CEO ONLY: Queries the complete HR & Workforce records across Users & Roles, Employee Directory (permanent/temporary, salaries, designations), Payroll profiles, Payslips, Bonuses/Penalties, Enterprise HRM synced financial vouchers, Employee Leave/HR Application Forms, and Vehicle Travel Forms.",
                new
                {
                    type = "object",
                    properties = new
                    {
                        query = new { type = "string", description = "Optional employee name, email, designation, role, or status filter" },
                        limit = new { type = "integer", description = "Max records per section (default 15)" }
                    }
                }
            ),
            (
                "query_ceo_projects_dpr_and_site_execution",
                "CEO ONLY: Queries Project Engineering & Field Site Execution records across Daily Progress Reports (DPRs, daily worker headcount, site activities, DPR employees), Client Site Visits, Project Technical Handovers, Site Quality Spot Checks, Material Receiving Forms, Site Item Procurements, Minutes of Meeting (MOMs & Execution MOMs), and Site Documents.",
                new
                {
                    type = "object",
                    properties = new
                    {
                        query = new { type = "string", description = "Optional site name, customer, engineer/in-charge name, or keyword filter" },
                        days = new { type = "integer", description = "Lookback window in days (default 180)" },
                        limit = new { type = "integer", description = "Max records per section (default 12)" }
                    }
                }
            ),
            (
                "query_ceo_contracts_assets_and_hse_compliance",
                "CEO ONLY: Queries Preventive Maintenance Contracts / AMCs, Customer Installed Assets (serial numbers, status, expiry), HSE Safety ToolBox Talks, Staff Trainings, Site Incident Records, Inspection Checklist Results, Store Daily Tool Logs, and Site Tool Stocks.",
                new
                {
                    type = "object",
                    properties = new
                    {
                        query = new { type = "string", description = "Optional contract, customer, site, asset, or supervisor keyword" },
                        limit = new { type = "integer", description = "Max records per section (default 12)" }
                    }
                }
            ),
            (
                "query_ceo_full_financial_and_commercial_ledger",
                "CEO ONLY: Queries the complete Commercial, Receivables, Payables, Treasury & Supply Chain ledger — Supply Quotations, Tax Sales Invoices, Service Invoices, Payment Transactions, Bank Accounts, Cheques, ARF Advances (pending CEO/Director/Accounts, released, returned, ARF exception requests), Expense Claims, Vendor Purchase Orders, Competitive Procurement Quotes, Vendors, Stock Transfers, and Stock Adjustments.",
                new
                {
                    type = "object",
                    properties = new
                    {
                        query = new { type = "string", description = "Optional customer, vendor, invoice/quote/ARF/cheque number, or status filter" },
                        days = new { type = "integer", description = "Optional lookback window in days (default 180)" },
                        limit = new { type = "integer", description = "Max records per section (default 12)" }
                    }
                }
            ),
            (
                "query_ceo_audit_logs_and_system_health",
                "CEO ONLY: Queries ERP Audit Logs & User Activity Trails (who created, updated, approved, or deleted records and when), Background System Failures, Mobile/Offline Sync Logs & Conflicts, Sales Meeting Reminders, and Workspace Subscription/Settings.",
                new
                {
                    type = "object",
                    properties = new
                    {
                        query = new { type = "string", description = "Optional user name/email, module/entity name, or action filter" },
                        days = new { type = "integer", description = "Lookback window in days (default 90)" },
                        limit = new { type = "integer", description = "Max audit log rows to return (default 20)" }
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
            "query_sales_portal_visits_and_calendar" => CanViewSalesLeadsSync() || CanScheduleSalesMeetingSync(),
            "query_arf_returns_and_expense_settlement" => true,
            "query_staff_forms_and_vehicle_travel" => true,
            "query_role_projects_contracts_and_store_logs" => CanAccessRoleProjectsContractsOrStoreSync(),
            "query_procurement_and_pos" => CanViewProcurementSync(),
            "query_cheques_and_treasury" => CanViewChequesAndTreasurySync(),
            "propose_create_customer" => CanCreateCustomerSync(),
            "propose_create_sales_lead" => CanCreateSalesLeadSync(),
            "propose_schedule_sales_meeting" => CanScheduleSalesMeetingSync(),
            "propose_create_work_order" => CanCreateWorkOrderSync(),
            "propose_create_draft_quotation" => CanCreateQuotationsSync(),
            "propose_update_ai_quota" => IsCeoSync(),
            "query_ceo_worker_and_team_performance" => IsCeoSync(),
            "query_ceo_hr_employees_and_payroll" => IsCeoSync(),
            "query_ceo_projects_dpr_and_site_execution" => IsCeoSync(),
            "query_ceo_contracts_assets_and_hse_compliance" => IsCeoSync(),
            "query_ceo_full_financial_and_commercial_ledger" => IsCeoSync(),
            "query_ceo_audit_logs_and_system_health" => IsCeoSync(),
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
