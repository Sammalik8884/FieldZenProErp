using System;
using System.Linq;
using System.Security.Claims;
using System.Text.Json;
using System.Threading.Tasks;
using FieldZenPro.Domain.Entities.Platform;
using FieldZenPro.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace FieldZenPro.Api.Controllers
{
    [Route("api/platform")]
    [ApiController]
    [Authorize(Policy = "PlatformOwner")]
    public class PlatformBillingController : ControllerBase
    {
        private readonly ApplicationDbContext _db;

        public PlatformBillingController(ApplicationDbContext db)
        {
            _db = db;
        }

        private string ActorEmail =>
            (User.FindFirstValue(ClaimTypes.Email) ?? User.FindFirstValue("email") ?? "unknown").Trim().ToLowerInvariant();

        private string? ClientIp() => HttpContext.Connection.RemoteIpAddress?.ToString();

        [HttpGet("billing/invoices")]
        public async Task<IActionResult> GetInvoices(
            [FromQuery] int? tenantId = null,
            [FromQuery] string? status = null)
        {
            var query = from inv in _db.PlatformInvoices.AsNoTracking()
                        join t in _db.Tenants.AsNoTracking() on inv.TenantId equals t.Id into tj
                        from t in tj.DefaultIfEmpty()
                        select new { inv, companyName = t != null ? t.CompanyName : "(deleted company)" };

            if (tenantId.HasValue && tenantId.Value > 0)
                query = query.Where(x => x.inv.TenantId == tenantId.Value);

            if (!string.IsNullOrWhiteSpace(status) && !string.Equals(status, "all", StringComparison.OrdinalIgnoreCase))
            {
                var st = status.Trim();
                query = query.Where(x => x.inv.Status == st);
            }

            var list = await query
                .OrderByDescending(x => x.inv.CreatedAt)
                .Select(x => new
                {
                    id = x.inv.Id,
                    tenantId = x.inv.TenantId,
                    companyName = x.companyName,
                    invoiceNumber = x.inv.InvoiceNumber,
                    periodLabel = x.inv.PeriodLabel,
                    amountPkr = x.inv.AmountPkr,
                    amount = x.inv.AmountPkr,
                    currency = x.inv.Currency,
                    status = x.inv.Status,
                    dueDate = x.inv.DueDate,
                    paidAt = x.inv.PaidAt,
                    paymentMethod = x.inv.PaymentMethod,
                    paymentReference = x.inv.PaymentReference,
                    notes = x.inv.Notes,
                    createdAt = x.inv.CreatedAt
                })
                .ToListAsync();

            return Ok(list);
        }

        [HttpPost("billing/invoices")]
        public async Task<IActionResult> CreateInvoice([FromBody] CreatePlatformInvoiceRequest? req)
        {
            if (req == null || req.TenantId <= 0)
                return BadRequest(new { error = "tenantId is required." });
            if (string.IsNullOrWhiteSpace(req.PeriodLabel))
                return BadRequest(new { error = "periodLabel is required." });
            var invoiceAmount = req.AmountPkr != 0m ? req.AmountPkr : (req.Amount ?? 0m);
            if (invoiceAmount < 0)
                return BadRequest(new { error = "amountPkr cannot be negative." });

            var tenant = await _db.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == req.TenantId);
            if (tenant == null)
                return NotFound(new { error = "Company not found." });

            var invoiceNumber = string.IsNullOrWhiteSpace(req.InvoiceNumber)
                ? $"FZP-{DateTime.UtcNow:yyyyMM}-{Guid.NewGuid().ToString("N")[..6].ToUpperInvariant()}"
                : req.InvoiceNumber.Trim();

            if (await _db.PlatformInvoices.AsNoTracking().AnyAsync(i => i.InvoiceNumber == invoiceNumber))
                return BadRequest(new { error = $"Invoice number '{invoiceNumber}' already exists." });

            var invoiceCurrency = !string.IsNullOrWhiteSpace(req.Currency)
                ? req.Currency.Trim().ToUpperInvariant()
                : (!string.IsNullOrWhiteSpace(tenant.BillingCurrency) ? tenant.BillingCurrency.Trim().ToUpperInvariant() : "PKR");
            if (invoiceCurrency.Length > 8) invoiceCurrency = invoiceCurrency.Substring(0, 8);

            var now = DateTime.UtcNow;
            var dueDate = req.DueDate.HasValue && req.DueDate.Value != default
                ? req.DueDate.Value
                : now.AddDays(7);

            var inv = new PlatformInvoice
            {
                TenantId = tenant.Id,
                InvoiceNumber = invoiceNumber,
                PeriodLabel = req.PeriodLabel.Trim(),
                AmountPkr = invoiceAmount,
                Currency = invoiceCurrency,
                Status = "Pending",
                DueDate = dueDate,
                Notes = req.Notes?.Trim(),
                CreatedAt = now
            };

            _db.PlatformInvoices.Add(inv);
            AddAudit("INVOICE_CREATED", tenant.Id, tenant.CompanyName, new
            {
                invoiceNumber = inv.InvoiceNumber,
                periodLabel = inv.PeriodLabel,
                amountPkr = inv.AmountPkr,
                currency = inv.Currency,
                dueDate = inv.DueDate
            });
            await _db.SaveChangesAsync();

            return Ok(new
            {
                id = inv.Id,
                tenantId = inv.TenantId,
                companyName = tenant.CompanyName,
                invoiceNumber = inv.InvoiceNumber,
                periodLabel = inv.PeriodLabel,
                amountPkr = inv.AmountPkr,
                amount = inv.AmountPkr,
                currency = inv.Currency,
                status = inv.Status,
                dueDate = inv.DueDate,
                paidAt = inv.PaidAt,
                paymentMethod = inv.PaymentMethod,
                paymentReference = inv.PaymentReference,
                notes = inv.Notes,
                createdAt = inv.CreatedAt
            });
        }

        [HttpPost("billing/invoices/{id:int}/mark-paid")]
        public async Task<IActionResult> MarkInvoicePaid(int id, [FromBody] MarkPlatformInvoicePaidRequest? req)
        {
            var inv = await _db.PlatformInvoices.FirstOrDefaultAsync(i => i.Id == id);
            if (inv == null) return NotFound(new { error = "Invoice not found." });

            var tenant = await _db.Tenants.FirstOrDefaultAsync(t => t.Id == inv.TenantId);
            var now = DateTime.UtcNow;

            inv.Status = "Paid";
            inv.PaidAt = now;
            inv.PaymentMethod = string.IsNullOrWhiteSpace(req?.PaymentMethod) ? "Bank Transfer" : req.PaymentMethod.Trim();
            inv.PaymentReference = req?.PaymentReference?.Trim();
            if (!string.IsNullOrWhiteSpace(req?.Notes))
                inv.Notes = req.Notes.Trim();

            var extendDays = req?.ExtendSubscriptionDays ?? req?.ExtendDays ?? 0;
            if (tenant != null && extendDays > 0)
            {
                var baseDate = tenant.SubscriptionExpiresAt > now ? tenant.SubscriptionExpiresAt : now;
                tenant.SubscriptionExpiresAt = baseDate.AddDays(extendDays);
            }

            AddAudit("INVOICE_MARKED_PAID", inv.TenantId, tenant?.CompanyName ?? string.Empty, new
            {
                invoiceId = inv.Id,
                invoiceNumber = inv.InvoiceNumber,
                amountPkr = inv.AmountPkr,
                currency = inv.Currency,
                paymentMethod = inv.PaymentMethod,
                paymentReference = inv.PaymentReference
            });
            await _db.SaveChangesAsync();

            return Ok(new
            {
                id = inv.Id,
                tenantId = inv.TenantId,
                companyName = tenant?.CompanyName ?? "(deleted company)",
                invoiceNumber = inv.InvoiceNumber,
                periodLabel = inv.PeriodLabel,
                amountPkr = inv.AmountPkr,
                amount = inv.AmountPkr,
                currency = inv.Currency,
                status = inv.Status,
                dueDate = inv.DueDate,
                paidAt = inv.PaidAt,
                paymentMethod = inv.PaymentMethod,
                paymentReference = inv.PaymentReference,
                notes = inv.Notes,
                createdAt = inv.CreatedAt
            });
        }

        [HttpGet("announcements")]
        public async Task<IActionResult> GetAnnouncements()
        {
            var list = await _db.PlatformAnnouncements.AsNoTracking()
                .OrderByDescending(a => a.CreatedAt)
                .Select(a => new
                {
                    id = a.Id,
                    title = a.Title,
                    message = a.Message,
                    severity = a.Severity,
                    isActive = a.IsActive,
                    expiresAt = a.ExpiresAt,
                    createdAt = a.CreatedAt
                })
                .ToListAsync();

            return Ok(list);
        }

        [HttpPost("announcements")]
        public async Task<IActionResult> CreateAnnouncement([FromBody] CreatePlatformAnnouncementRequest? req)
        {
            if (req == null || string.IsNullOrWhiteSpace(req.Title) || string.IsNullOrWhiteSpace(req.Message))
                return BadRequest(new { error = "title and message are required." });

            var severity = (req.Severity ?? "info").Trim().ToLowerInvariant();
            if (severity != "info" && severity != "warning" && severity != "critical")
                severity = "info";

            var ann = new PlatformAnnouncement
            {
                Title = req.Title.Trim(),
                Message = req.Message.Trim(),
                Severity = severity,
                IsActive = req.IsActive ?? true,
                ExpiresAt = req.ExpiresAt,
                CreatedAt = DateTime.UtcNow
            };

            _db.PlatformAnnouncements.Add(ann);
            AddAudit("ANNOUNCEMENT_CREATED", null, "Platform", new
            {
                title = ann.Title,
                severity = ann.Severity,
                expiresAt = ann.ExpiresAt
            });
            await _db.SaveChangesAsync();

            return Ok(new
            {
                id = ann.Id,
                title = ann.Title,
                message = ann.Message,
                severity = ann.Severity,
                isActive = ann.IsActive,
                expiresAt = ann.ExpiresAt,
                createdAt = ann.CreatedAt
            });
        }

        [HttpDelete("announcements/{id:int}")]
        public async Task<IActionResult> DeleteAnnouncement(int id)
        {
            var ann = await _db.PlatformAnnouncements.FirstOrDefaultAsync(a => a.Id == id);
            if (ann == null) return NotFound(new { error = "Announcement not found." });

            var title = ann.Title;
            _db.PlatformAnnouncements.Remove(ann);
            AddAudit("ANNOUNCEMENT_DELETED", null, "Platform", new { announcementId = id, title });
            await _db.SaveChangesAsync();

            return Ok(new { message = "Announcement deleted." });
        }

        [HttpGet("audit-logs")]
        public async Task<IActionResult> GetAuditLogs(
            [FromQuery] int? tenantId = null,
            [FromQuery] string? action = null,
            [FromQuery] string? search = null,
            [FromQuery] int page = 1,
            [FromQuery] int pageSize = 50,
            [FromQuery] int? limit = null)
        {
            if (page < 1) page = 1;
            var effectiveSize = limit ?? pageSize;
            if (effectiveSize < 1) effectiveSize = 50;
            if (effectiveSize > 500) effectiveSize = 500;

            var query = _db.PlatformAuditLogs.AsNoTracking().AsQueryable();

            if (tenantId.HasValue && tenantId.Value > 0)
                query = query.Where(a => a.TargetTenantId == tenantId.Value);

            if (!string.IsNullOrWhiteSpace(action))
            {
                var act = action.Trim();
                query = query.Where(a => a.Action == act);
            }

            if (!string.IsNullOrWhiteSpace(search))
            {
                var s = search.Trim();
                query = query.Where(a =>
                    a.ActorEmail.Contains(s) ||
                    a.Action.Contains(s) ||
                    a.TargetCompanyName.Contains(s) ||
                    a.DetailsJson.Contains(s));
            }

            var totalCount = await query.CountAsync();
            var items = await query
                .OrderByDescending(a => a.CreatedAt)
                .Skip((page - 1) * effectiveSize)
                .Take(effectiveSize)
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

            return Ok(new
            {
                items,
                totalCount,
                page,
                pageSize = effectiveSize
            });
        }

        private void AddAudit(string action, int? targetTenantId, string targetCompanyName, object details)
        {
            _db.PlatformAuditLogs.Add(new PlatformAuditLog
            {
                ActorEmail = ActorEmail,
                Action = action,
                TargetTenantId = targetTenantId,
                TargetCompanyName = targetCompanyName,
                DetailsJson = JsonSerializer.Serialize(details),
                IpAddress = ClientIp(),
                CreatedAt = DateTime.UtcNow
            });
        }
    }

    public class CreatePlatformInvoiceRequest
    {
        public int TenantId { get; set; }
        public string? InvoiceNumber { get; set; }
        public string PeriodLabel { get; set; } = string.Empty;
        public decimal AmountPkr { get; set; }
        /// <summary>Optional amount in Currency; used when AmountPkr is 0.</summary>
        public decimal? Amount { get; set; }
        /// <summary>Optional ISO currency code. Defaults to the tenant billing currency, then PKR.</summary>
        public string? Currency { get; set; }
        public DateTime? DueDate { get; set; }
        public string? Notes { get; set; }
    }

    public class MarkPlatformInvoicePaidRequest
    {
        public string PaymentMethod { get; set; } = "Bank Transfer";
        public string? PaymentReference { get; set; }
        public string? Notes { get; set; }
        public int? ExtendSubscriptionDays { get; set; }
        public int? ExtendDays { get; set; }
    }

    public class CreatePlatformAnnouncementRequest
    {
        public string Title { get; set; } = string.Empty;
        public string Message { get; set; } = string.Empty;
        public string Severity { get; set; } = "info";
        public bool? IsActive { get; set; }
        public DateTime? ExpiresAt { get; set; }
    }
}
