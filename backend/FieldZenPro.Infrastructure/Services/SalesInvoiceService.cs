using Microsoft.EntityFrameworkCore;
using FieldZenPro.Application.DTOs.SalesInvoices;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Entities.sales;
using FieldZenPro.Infrastructure.Persistence;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;

namespace FieldZenPro.Infrastructure.Services
{
    public class SalesInvoiceService : ISalesInvoiceService
    {
        private readonly ApplicationDbContext _context;
        private readonly ISalesInvoicePdfService _pdfService;
        private readonly ICurrentUserService _currentUser;
        private readonly ITenantBrandingService _branding;

        public SalesInvoiceService(
            ApplicationDbContext context,
            ISalesInvoicePdfService pdfService,
            ICurrentUserService currentUser,
            ITenantBrandingService branding)
        {
            _context = context;
            _pdfService = pdfService;
            _currentUser = currentUser;
            _branding = branding;
        }

        // SalesInvoice has no global tenant filter, so EVERY query here must scope to the caller's company.
        private int CurrentTenant => _currentUser.TenantId ?? -1;

        public async Task<SalesInvoiceDto> CreateInvoiceAsync(CreateSalesInvoiceDto dto, string userId)
        {
            var companyNtn = string.IsNullOrWhiteSpace(dto.CompanyNtnRef)
                ? (await _branding.GetCurrentAsync()).NtnNumber
                : dto.CompanyNtnRef;

            var invoice = new SalesInvoice
            {
                InvoiceNumber = dto.InvoiceNumber,
                InvoiceDate = dto.InvoiceDate,
                InvoiceType = dto.InvoiceType,
                CustomerName = dto.CustomerName,
                ContactPerson = dto.ContactPerson,
                SiteName = dto.SiteName,
                SiteNtn = dto.SiteNtn,
                ProjectName = dto.ProjectName,
                ScopeOfWork = dto.ScopeOfWork,
                PoRef = dto.PoRef,
                SesRef = dto.SesRef,
                CompanyNtnRef = companyNtn,
                SubTotal = dto.SubTotal,
                GstPercentage = dto.GstPercentage,
                GstAmount = dto.GstAmount,
                GrandTotal = dto.GrandTotal,
                AmountInWords = dto.AmountInWords,
                CreatedByUserId = userId,
                Items = dto.Items.Select(i => new SalesInvoiceItem
                {
                    SNo = i.SNo,
                    Description = i.Description,
                    ItemReferenceNumber = i.ItemReferenceNumber,
                    Quantity = i.Quantity,
                    Unit = i.Unit,
                    Rate = i.Rate,
                    Amount = i.Amount
                }).ToList()
            };

            _context.SalesInvoices.Add(invoice);
            await _context.SaveChangesAsync();

            return await GetInvoiceByIdAsync(invoice.Id);
        }

        public async Task<SalesInvoiceDto> UpdateInvoiceAsync(int id, CreateSalesInvoiceDto dto, string userId)
        {
            var invoice = await _context.SalesInvoices
                .Include(x => x.Items)
                .FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted && x.TenantId == CurrentTenant);

            if (invoice == null) throw new Exception("Invoice not found.");
            _context.ApplyExpectedRowVersion(invoice, dto.RowVersion);

            invoice.InvoiceNumber = dto.InvoiceNumber;
            invoice.InvoiceDate = dto.InvoiceDate;
            invoice.InvoiceType = dto.InvoiceType;
            invoice.CustomerName = dto.CustomerName;
            invoice.ContactPerson = dto.ContactPerson;
            invoice.SiteName = dto.SiteName;
            invoice.SiteNtn = dto.SiteNtn;
            invoice.ProjectName = dto.ProjectName;
            invoice.ScopeOfWork = dto.ScopeOfWork;
            invoice.PoRef = dto.PoRef;
            invoice.SesRef = dto.SesRef;
            invoice.CompanyNtnRef = dto.CompanyNtnRef;
            invoice.SubTotal = dto.SubTotal;
            invoice.GstPercentage = dto.GstPercentage;
            invoice.GstAmount = dto.GstAmount;
            invoice.GrandTotal = dto.GrandTotal;
            invoice.AmountInWords = dto.AmountInWords;

            _context.SalesInvoiceItems.RemoveRange(invoice.Items);
            
            invoice.Items = dto.Items.Select(i => new SalesInvoiceItem
            {
                SNo = i.SNo,
                Description = i.Description,
                ItemReferenceNumber = i.ItemReferenceNumber,
                Quantity = i.Quantity,
                Unit = i.Unit,
                Rate = i.Rate,
                Amount = i.Amount
            }).ToList();

            await _context.SaveChangesAsync();

            return await GetInvoiceByIdAsync(invoice.Id);
        }

        public async Task<SalesInvoiceDto> GetInvoiceByIdAsync(int id)
        {
            var invoice = await _context.SalesInvoices
                .Include(x => x.Items)
                .FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted && x.TenantId == CurrentTenant);

            if (invoice == null) throw new Exception("Invoice not found.");

            return MapToDto(invoice);
        }

        public async Task<IEnumerable<SalesInvoiceDto>> GetAllInvoicesAsync()
        {
            var invoices = await _context.SalesInvoices
                .Include(x => x.Items)
                .Where(x => !x.IsDeleted && x.TenantId == CurrentTenant)
                .OrderByDescending(x => x.InvoiceDate)
                .ToListAsync();

            return invoices.Select(MapToDto);
        }

        public async Task DeleteInvoiceAsync(int id)
        {
            var invoice = await _context.SalesInvoices.FirstOrDefaultAsync(x => x.Id == id && x.TenantId == CurrentTenant);
            if (invoice != null)
            {
                invoice.IsDeleted = true;
                await _context.SaveChangesAsync();
            }
        }

        public async Task<byte[]> GeneratePdfAsync(int id)
        {
            var dto = await GetInvoiceByIdAsync(id);
            var settings = await _branding.GetCurrentAsync();
            return _pdfService.GeneratePdf(dto, settings);
        }

        private SalesInvoiceDto MapToDto(SalesInvoice invoice)
        {
            return new SalesInvoiceDto
            {
                RowVersionBytes = invoice.RowVersion,
                Id = invoice.Id,
                InvoiceNumber = invoice.InvoiceNumber,
                InvoiceDate = invoice.InvoiceDate,
                InvoiceType = invoice.InvoiceType,
                CustomerName = invoice.CustomerName,
                ContactPerson = invoice.ContactPerson,
                SiteName = invoice.SiteName,
                SiteNtn = invoice.SiteNtn,
                ProjectName = invoice.ProjectName,
                ScopeOfWork = invoice.ScopeOfWork,
                PoRef = invoice.PoRef,
                SesRef = invoice.SesRef,
                CompanyNtnRef = invoice.CompanyNtnRef,
                SubTotal = invoice.SubTotal,
                GstPercentage = invoice.GstPercentage,
                GstAmount = invoice.GstAmount,
                GrandTotal = invoice.GrandTotal,
                AmountInWords = invoice.AmountInWords,
                CreatedByUserId = invoice.CreatedByUserId,
                Items = invoice.Items.Where(i => !i.IsDeleted).OrderBy(i => i.SNo).Select(i => new SalesInvoiceItemDto
                {
                    Id = i.Id,
                    SNo = i.SNo,
                    Description = i.Description,
                    ItemReferenceNumber = i.ItemReferenceNumber,
                    Quantity = i.Quantity,
                    Unit = i.Unit,
                    Rate = i.Rate,
                    Amount = i.Amount
                }).ToList()
            };
        }
    }
}
