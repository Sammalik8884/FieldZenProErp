using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using FieldZenPro.Application.DTOs;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Constants;
using FieldZenPro.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace FieldZenPro.Api.Controllers
{
    [Route("api/[controller]")]
    [ApiController]
    [Authorize]
    public class SearchController : ControllerBase
    {
        private readonly ApplicationDbContext _context;
        private readonly ICurrentUserService _currentUserService;
        private readonly ITenantPermissionService _permissions;

        public SearchController(
            ApplicationDbContext context,
            ICurrentUserService currentUserService,
            ITenantPermissionService permissions)
        {
            _context = context;
            _currentUserService = currentUserService;
            _permissions = permissions;
        }

        [HttpGet]
        public async Task<ActionResult<List<GlobalSearchDto>>> Search([FromQuery] string? q = null)
        {
            if (string.IsNullOrWhiteSpace(q) || _currentUserService.TenantId == null)
                return Ok(new List<GlobalSearchDto>());

            var term = q.Trim().ToLower();
            var tenantId = _currentUserService.TenantId.Value;
            const int limit = 5;
            var results = new List<GlobalSearchDto>();

            var roles = (_currentUserService.Roles ?? Enumerable.Empty<string>())
                .ToHashSet(StringComparer.OrdinalIgnoreCase);

            bool hasSupplyAccess = await _permissions.HasCapabilityAsync(Capabilities.SupplyQuotationsAccess);
            bool canSearchEmployees = roles.Contains("CEO")
                                   || roles.Contains("Project Director")
                                   || roles.Contains("Accounts Head")
                                   || roles.Contains("Admin")
                                   || roles.Contains("Manager");
            bool canSearchTeamMembers = roles.Contains("CEO")
                                     || roles.Contains("Project Director")
                                     || roles.Contains("Admin")
                                     || roles.Contains("Manager");

            // 1. Customers
            var customers = await _context.Customers
                .AsNoTracking()
                .Where(c => c.TenantId == tenantId && !c.IsDeleted &&
                    ((c.CompanyName != null && c.CompanyName.ToLower().Contains(term)) ||
                     (c.Name != null && c.Name.ToLower().Contains(term)) ||
                     (c.Email != null && c.Email.ToLower().Contains(term)) ||
                     (c.ContactPersonName != null && c.ContactPersonName.ToLower().Contains(term)) ||
                     (c.Phone != null && c.Phone.ToLower().Contains(term))))
                .Take(limit)
                .Select(c => new GlobalSearchDto
                {
                    Id = c.Id.ToString(),
                    Title = (c.CompanyName != null && c.CompanyName != "" ? c.CompanyName : c.Name) ?? "Customer",
                    Subtitle = (c.ContactPersonName != null && c.ContactPersonName != ""
                        ? c.ContactPersonName
                        : (c.Email != null && c.Email != "" ? c.Email : c.Phone)) ?? "Customer",
                    Type = "Customer",
                    Path = "/customers"
                })
                .ToListAsync();
            results.AddRange(customers);

            // 2. Sites
            var sites = await _context.Sites
                .AsNoTracking()
                .Where(s => s.TenantId == tenantId && !s.IsDeleted &&
                    ((s.Name != null && s.Name.ToLower().Contains(term)) ||
                     (s.Address != null && s.Address.ToLower().Contains(term)) ||
                     (s.City != null && s.City.ToLower().Contains(term))))
                .Take(limit)
                .Select(s => new GlobalSearchDto
                {
                    Id = s.Id.ToString(),
                    Title = s.Name ?? "Site",
                    Subtitle = (s.Customer != null
                        ? (s.Customer.CompanyName != null && s.Customer.CompanyName != "" ? s.Customer.CompanyName : s.Customer.Name)
                        : s.City) ?? "Site",
                    Type = "Site",
                    Path = "/sites"
                })
                .ToListAsync();
            results.AddRange(sites);

            // 3. Quotations
            var quotations = await _context.Quotations
                .AsNoTracking()
                .Where(qt => qt.TenantId == tenantId && !qt.IsDeleted &&
                    ((qt.QuoteNumber != null && qt.QuoteNumber.ToLower().Contains(term)) ||
                     (qt.QuoteHeadline != null && qt.QuoteHeadline.ToLower().Contains(term)) ||
                     (qt.Notes != null && qt.Notes.ToLower().Contains(term)) ||
                     (qt.Customer != null && qt.Customer.CompanyName != null && qt.Customer.CompanyName.ToLower().Contains(term)) ||
                     (qt.Customer != null && qt.Customer.Name != null && qt.Customer.Name.ToLower().Contains(term))))
                .Take(limit)
                .Select(qt => new GlobalSearchDto
                {
                    Id = qt.Id.ToString(),
                    Title = qt.QuoteNumber ?? ("QT-" + qt.Id.ToString()),
                    Subtitle = (qt.Customer != null
                        ? (qt.Customer.CompanyName != null && qt.Customer.CompanyName != "" ? qt.Customer.CompanyName : qt.Customer.Name)
                        : qt.QuoteHeadline) ?? "Quotation",
                    Type = "Quotation",
                    Path = "/quotations/edit/" + qt.Id.ToString()
                })
                .ToListAsync();
            results.AddRange(quotations);

            // 4. Supply Quotations & 5. Sales Invoices (gated by SupplyQuotationsAccess)
            if (hasSupplyAccess)
            {
                var supplyQuotations = await _context.SupplyQuotations
                    .AsNoTracking()
                    .Where(sq => sq.TenantId == tenantId && !sq.IsDeleted &&
                        ((sq.QuoteNumber != null && sq.QuoteNumber.ToLower().Contains(term)) ||
                         (sq.HeaderCompany != null && sq.HeaderCompany.ToLower().Contains(term)) ||
                         (sq.HeaderToName != null && sq.HeaderToName.ToLower().Contains(term)) ||
                         (sq.QuotationFor != null && sq.QuotationFor.ToLower().Contains(term))))
                    .Take(limit)
                    .Select(sq => new GlobalSearchDto
                    {
                        Id = sq.Id.ToString(),
                        Title = sq.QuoteNumber ?? ("SQ-" + sq.Id.ToString()),
                        Subtitle = (sq.HeaderCompany != null && sq.HeaderCompany != ""
                            ? sq.HeaderCompany
                            : (sq.QuotationFor != null && sq.QuotationFor != "" ? sq.QuotationFor : sq.HeaderToName)) ?? "Supply Quotation",
                        Type = "Supply Quotation",
                        Path = "/supply-quotations/edit/" + sq.Id.ToString()
                    })
                    .ToListAsync();
                results.AddRange(supplyQuotations);

                var salesInvoices = await _context.SalesInvoices
                    .AsNoTracking()
                    .Where(si => si.TenantId == tenantId && !si.IsDeleted &&
                        ((si.InvoiceNumber != null && si.InvoiceNumber.ToLower().Contains(term)) ||
                         (si.CustomerName != null && si.CustomerName.ToLower().Contains(term)) ||
                         (si.ContactPerson != null && si.ContactPerson.ToLower().Contains(term)) ||
                         (si.ProjectName != null && si.ProjectName.ToLower().Contains(term)) ||
                         (si.SiteName != null && si.SiteName.ToLower().Contains(term))))
                    .Take(limit)
                    .Select(si => new GlobalSearchDto
                    {
                        Id = si.Id.ToString(),
                        Title = si.InvoiceNumber ?? ("SI-" + si.Id.ToString()),
                        Subtitle = (si.CustomerName != null && si.CustomerName != "" ? si.CustomerName : si.ProjectName) ?? "Sales Invoice",
                        Type = "Sales Invoice",
                        Path = "/sales-invoices/edit/" + si.Id.ToString()
                    })
                    .ToListAsync();
                results.AddRange(salesInvoices);
            }

            // 6. Invoices
            var invoices = await _context.Invoices
                .AsNoTracking()
                .Where(i => i.TenantId == tenantId && !i.IsDeleted &&
                    ((i.InvoiceNumber != null && i.InvoiceNumber.ToLower().Contains(term)) ||
                     (i.Customer != null && i.Customer.CompanyName != null && i.Customer.CompanyName.ToLower().Contains(term)) ||
                     (i.Customer != null && i.Customer.Name != null && i.Customer.Name.ToLower().Contains(term))))
                .Take(limit)
                .Select(i => new GlobalSearchDto
                {
                    Id = i.Id.ToString(),
                    Title = i.InvoiceNumber ?? ("INV-" + i.Id.ToString()),
                    Subtitle = (i.Customer != null
                        ? (i.Customer.CompanyName != null && i.Customer.CompanyName != "" ? i.Customer.CompanyName : i.Customer.Name)
                        : "Invoice") ?? "Invoice",
                    Type = "Invoice",
                    Path = "/invoices"
                })
                .ToListAsync();
            results.AddRange(invoices);

            // 7. Amount Request Forms (ARF)
            var arfs = await _context.AmountRequestForms
                .AsNoTracking()
                .Where(a => a.TenantId == tenantId && !a.IsDeleted &&
                    ((a.ArfNumber != null && a.ArfNumber.ToLower().Contains(term)) ||
                     (a.EmployeeName != null && a.EmployeeName.ToLower().Contains(term)) ||
                     (a.PurposeOfAdvance != null && a.PurposeOfAdvance.ToLower().Contains(term))))
                .Take(limit)
                .Select(a => new GlobalSearchDto
                {
                    Id = a.Id.ToString(),
                    Title = (a.ArfNumber != null && a.ArfNumber != "" ? a.ArfNumber : ("ARF-" + a.Id.ToString())),
                    Subtitle = (a.EmployeeName != null && a.EmployeeName != "" ? a.EmployeeName : a.PurposeOfAdvance) ?? "ARF",
                    Type = "ARF",
                    Path = "/amount-request"
                })
                .ToListAsync();
            results.AddRange(arfs);

            // 8. Expenses
            var expenses = await _context.Expenses
                .AsNoTracking()
                .Where(ex => ex.TenantId == tenantId && !ex.IsDeleted &&
                    ((ex.CreatedByEmail != null && ex.CreatedByEmail.ToLower().Contains(term)) ||
                     (ex.Status != null && ex.Status.ToLower().Contains(term))))
                .Take(limit)
                .Select(ex => new GlobalSearchDto
                {
                    Id = ex.Id.ToString(),
                    Title = (ex.CreatedByEmail != null && ex.CreatedByEmail != "" ? ex.CreatedByEmail : ("Expense #" + ex.Id.ToString())),
                    Subtitle = ex.Status ?? "Expense",
                    Type = "Expense",
                    Path = "/expenses/edit/" + ex.Id.ToString()
                })
                .ToListAsync();
            results.AddRange(expenses);

            // 9. Work Orders
            var workOrders = await _context.WorkOrders
                .AsNoTracking()
                .Where(w => w.TenantId == tenantId && !w.IsDeleted &&
                    ((w.JobNumber != null && w.JobNumber.ToLower().Contains(term)) ||
                     (w.Description != null && w.Description.ToLower().Contains(term))))
                .Take(limit)
                .Select(w => new GlobalSearchDto
                {
                    Id = w.Id.ToString(),
                    Title = (w.JobNumber != null && w.JobNumber != "" ? w.JobNumber : ("WO-" + w.Id.ToString())),
                    Subtitle = w.Description ?? "Work Order",
                    Type = "Work Order",
                    Path = "/job/" + w.Id.ToString()
                })
                .ToListAsync();
            results.AddRange(workOrders);

            // 10. Products
            var products = await _context.Products
                .AsNoTracking()
                .Where(p => p.TenantId == tenantId && !p.IsDeleted &&
                    ((p.Name != null && p.Name.ToLower().Contains(term)) ||
                     (p.ItemCode != null && p.ItemCode.ToLower().Contains(term)) ||
                     (p.SupplierItemCode != null && p.SupplierItemCode.ToLower().Contains(term)) ||
                     (p.Brand != null && p.Brand.ToLower().Contains(term))))
                .Take(limit)
                .Select(p => new GlobalSearchDto
                {
                    Id = p.Id.ToString(),
                    Title = p.Name ?? "Product",
                    Subtitle = (p.ItemCode != null && p.ItemCode != ""
                        ? p.ItemCode
                        : (p.Brand != null && p.Brand != "" ? p.Brand : (p.Category != null ? p.Category.Name : "Product"))) ?? "Product",
                    Type = "Product",
                    Path = "/products"
                })
                .ToListAsync();
            results.AddRange(products);

            // 11. Assets
            var assets = await _context.Assets
                .AsNoTracking()
                .Where(a => a.TenantId == tenantId && !a.IsDeleted &&
                    ((a.Name != null && a.Name.ToLower().Contains(term)) ||
                     (a.SerialNumber != null && a.SerialNumber.ToLower().Contains(term)) ||
                     (a.Brand != null && a.Brand.ToLower().Contains(term)) ||
                     (a.Model != null && a.Model.ToLower().Contains(term))))
                .Take(limit)
                .Select(a => new GlobalSearchDto
                {
                    Id = a.Id.ToString(),
                    Title = a.Name ?? "Asset",
                    Subtitle = ((a.Brand ?? "") + " " + (a.Model ?? "") + " | S/N: " + (a.SerialNumber ?? "")).Trim(),
                    Type = "Asset",
                    Path = "/assets"
                })
                .ToListAsync();
            results.AddRange(assets);

            // 12. Contracts
            var contracts = await _context.Contracts
                .AsNoTracking()
                .Where(c => c.TenantId == tenantId && !c.IsDeleted &&
                    ((c.Title != null && c.Title.ToLower().Contains(term)) ||
                     (c.Customer != null && c.Customer.CompanyName != null && c.Customer.CompanyName.ToLower().Contains(term)) ||
                     (c.Customer != null && c.Customer.Name != null && c.Customer.Name.ToLower().Contains(term))))
                .Take(limit)
                .Select(c => new GlobalSearchDto
                {
                    Id = c.Id.ToString(),
                    Title = c.Title ?? "Contract",
                    Subtitle = (c.Customer != null
                        ? (c.Customer.CompanyName != null && c.Customer.CompanyName != "" ? c.Customer.CompanyName : c.Customer.Name)
                        : "Contract") ?? "Contract",
                    Type = "Contract",
                    Path = "/contracts"
                })
                .ToListAsync();
            results.AddRange(contracts);

            // 13. Purchase Orders
            var purchaseOrders = await _context.PurchaseOrders
                .AsNoTracking()
                .Where(po => po.TenantId == tenantId && !po.IsDeleted &&
                    ((po.PONumber != null && po.PONumber.ToLower().Contains(term)) ||
                     (po.Vendor != null && po.Vendor.Name != null && po.Vendor.Name.ToLower().Contains(term))))
                .Take(limit)
                .Select(po => new GlobalSearchDto
                {
                    Id = po.Id.ToString(),
                    Title = po.PONumber ?? ("PO-" + po.Id.ToString()),
                    Subtitle = (po.Vendor != null ? po.Vendor.Name : "Purchase Order") ?? "Purchase Order",
                    Type = "Purchase Order",
                    Path = "/procurement"
                })
                .ToListAsync();
            results.AddRange(purchaseOrders);

            // 14. Vendors
            var vendors = await _context.Vendors
                .AsNoTracking()
                .Where(v => v.TenantId == tenantId && !v.IsDeleted &&
                    ((v.Name != null && v.Name.ToLower().Contains(term)) ||
                     (v.Email != null && v.Email.ToLower().Contains(term)) ||
                     (v.ContactPerson != null && v.ContactPerson.ToLower().Contains(term))))
                .Take(limit)
                .Select(v => new GlobalSearchDto
                {
                    Id = v.Id.ToString(),
                    Title = v.Name ?? "Vendor",
                    Subtitle = (v.ContactPerson != null && v.ContactPerson != "" ? v.ContactPerson : v.Email) ?? "Vendor",
                    Type = "Vendor",
                    Path = "/procurement-flow/vendors"
                })
                .ToListAsync();

            if (vendors.Count < limit)
            {
                var procVendors = await _context.ProcurementVendors
                    .AsNoTracking()
                    .Where(pv => pv.TenantId == tenantId &&
                        ((pv.VendorName != null && pv.VendorName.ToLower().Contains(term)) ||
                         (pv.ContactPerson != null && pv.ContactPerson.ToLower().Contains(term)) ||
                         (pv.CityName != null && pv.CityName.ToLower().Contains(term))))
                    .Take(limit - vendors.Count)
                    .Select(pv => new GlobalSearchDto
                    {
                        Id = pv.Id.ToString(),
                        Title = pv.VendorName ?? "Vendor",
                        Subtitle = (pv.ContactPerson != null && pv.ContactPerson != "" ? pv.ContactPerson : pv.CityName) ?? "Vendor",
                        Type = "Vendor",
                        Path = "/procurement-flow/vendors"
                    })
                    .ToListAsync();
                vendors.AddRange(procVendors);
            }
            results.AddRange(vendors);

            // 15. Employees (gated to CEO, Project Director, Accounts Head)
            if (canSearchEmployees)
            {
                var employees = await _context.EmployeeInfos
                    .AsNoTracking()
                    .Where(emp => emp.TenantId == tenantId &&
                        ((emp.EmployeeNumber != null && emp.EmployeeNumber.ToLower().Contains(term)) ||
                         (emp.EmployeeName != null && emp.EmployeeName.ToLower().Contains(term)) ||
                         (emp.Designation != null && emp.Designation.ToLower().Contains(term))))
                    .Take(limit)
                    .Select(emp => new GlobalSearchDto
                    {
                        Id = emp.Id.ToString(),
                        Title = (emp.EmployeeName != null && emp.EmployeeName != "" ? emp.EmployeeName : emp.EmployeeNumber) ?? ("EMP-" + emp.Id.ToString()),
                        Subtitle = (emp.Designation != null && emp.Designation != "" ? emp.Designation : emp.EmployeeNumber) ?? "Employee",
                        Type = "Employee",
                        Path = "/hr/employees/" + emp.Id.ToString() + "/edit"
                    })
                    .ToListAsync();
                results.AddRange(employees);
            }

            // 16. Team Members (gated to CEO, Project Director)
            if (canSearchTeamMembers)
            {
                var users = await _context.Users
                    .AsNoTracking()
                    .Where(u => u.TenantId == tenantId && u.IsActive &&
                        ((u.FullName != null && u.FullName.ToLower().Contains(term)) ||
                         (u.Email != null && u.Email.ToLower().Contains(term))))
                    .Take(limit)
                    .Select(u => new GlobalSearchDto
                    {
                        Id = u.Id,
                        Title = (u.FullName != null && u.FullName != "" ? u.FullName : u.Email) ?? "User",
                        Subtitle = u.Email ?? "Team Member",
                        Type = "Team Member",
                        Path = "/users"
                    })
                    .ToListAsync();
                results.AddRange(users);
            }

            return Ok(results);
        }
    }
}
