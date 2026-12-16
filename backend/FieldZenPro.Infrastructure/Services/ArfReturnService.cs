using Microsoft.EntityFrameworkCore;
using FieldZenPro.Application.DTOs.Finance;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Constants;
using FieldZenPro.Domain.Entities.Finance;
using FieldZenPro.Infrastructure.Persistence;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;

namespace FieldZenPro.Infrastructure.Services
{
    public class ArfReturnService : IArfReturnService
    {
        private readonly ApplicationDbContext _context;
        private readonly ICurrentUserService _currentUserService;
        private readonly ITenantPermissionService _permissions;
        private readonly IEmailService _emailService;

        public ArfReturnService(
            ApplicationDbContext context,
            ICurrentUserService currentUserService,
            ITenantPermissionService permissions,
            IEmailService emailService)
        {
            _context = context;
            _currentUserService = currentUserService;
            _permissions = permissions;
            _emailService = emailService;
        }

        public async Task<List<ArfReturnDto>> GetAllAsync()
        {
            var email = _currentUserService.Email;

            var query = _context.ArfReturns.Include(r => r.AmountRequestForm).AsQueryable();

            bool canViewAll = await _permissions.HasCapabilityAsync(Capabilities.AccountsAccess) ||
                              await _permissions.HasCapabilityAsync(Capabilities.CeoOverride) ||
                              await _permissions.HasCapabilityAsync(Capabilities.DirectorApprove);

            if (!canViewAll)
            {
                query = query.Where(r => r.ReturnedByEmail == email);
            }

            var entities = await query.OrderByDescending(r => r.ReturnDate).ToListAsync();

            return entities.Select(e => new ArfReturnDto { Id = e.Id,
                AmountRequestFormId = e.AmountRequestFormId,
                ArfNumber = e.AmountRequestForm?.ArfNumber ?? "",
                ReturnAmount = e.ReturnAmount,
                Details = e.Details,
                ReturnDate = e.ReturnDate,
                ReturnedByEmail = e.ReturnedByEmail,
                IsDebt = e.IsDebt
            }).ToList();
        }

        public async Task<ArfReturnDto> CreateAsync(CreateArfReturnDto dto)
        {
            var email = _currentUserService.Email ?? "";
            
            var arf = await _context.AmountRequestForms.FindAsync(dto.AmountRequestFormId);
            if (arf == null) throw new Exception("ARF not found");

            var existingDebtReturns = await _context.ArfReturns
                .Where(r => r.AmountRequestFormId == dto.AmountRequestFormId && r.IsDebt)
                .SumAsync(r => r.ReturnAmount);

            bool isDebt = arf.Status.Contains("Released") || arf.Status.Contains("Paid");

            if (isDebt)
            {
                if (existingDebtReturns + dto.ReturnAmount > arf.AdvanceRequested)
                {
                    throw new Exception($"Return amount exceeds ARF balance. Maximum returnable: {arf.AdvanceRequested - existingDebtReturns}");
                }
            }
            else
            {
                if (dto.ReturnAmount > arf.AdvanceRequested)
                {
                    throw new Exception($"Return amount exceeds current ARF balance. Maximum returnable: {arf.AdvanceRequested}");
                }
                
                arf.AdvanceRequested -= dto.ReturnAmount;
                _context.AmountRequestForms.Update(arf);
            }

            var entity = new ArfReturn
            {
                AmountRequestFormId = dto.AmountRequestFormId,
                ReturnAmount = dto.ReturnAmount,
                Details = dto.Details,
                ReturnedByEmail = email,
                ReturnDate = DateTime.UtcNow,
                IsDebt = isDebt
            };

            _context.ArfReturns.Add(entity);
            await _context.SaveChangesAsync();

            try
            {
                var tenantId = entity.TenantId > 0 ? entity.TenantId : (_currentUserService.TenantId ?? arf.TenantId);
                if (tenantId > 0)
                {
                    var accountsEmails = await _permissions.GetWorkflowEmailsAsync(tenantId, "accounts");
                    var ceoEmails = await _permissions.GetWorkflowEmailsAsync(tenantId, "ceo");
                    var recipients = accountsEmails
                        .Concat(ceoEmails)
                        .Where(e => !string.IsNullOrWhiteSpace(e))
                        .Distinct(StringComparer.OrdinalIgnoreCase)
                        .ToList();

                    var subject = $"ARF Return Recorded - {arf.ArfNumber}";
                    var body = $"<p>An ARF return of <strong>{entity.ReturnAmount:N2}</strong> has been recorded against <strong>{arf.ArfNumber}</strong> by {email}.</p><p><strong>Details:</strong> {entity.Details}</p>";

                    foreach (var recipient in recipients)
                    {
                        try { await _emailService.SendEmailAsync(recipient, subject, body); } catch { }
                    }
                }
            }
            catch { }

            return new ArfReturnDto
            {
                Id = entity.Id,
                AmountRequestFormId = entity.AmountRequestFormId,
                ArfNumber = arf.ArfNumber,
                ReturnAmount = entity.ReturnAmount,
                Details = entity.Details,
                ReturnDate = entity.ReturnDate,
                ReturnedByEmail = entity.ReturnedByEmail,
                IsDebt = entity.IsDebt
            };
        }

        public async Task<decimal> GetDebtBalanceAsync(string email)
        {
            var debtReturns = await _context.ArfReturns
                .Where(r => r.ReturnedByEmail == email && r.IsDebt)
                .SumAsync(r => r.ReturnAmount);

            var debtExpenses = await _context.Expenses
                .Include(e => e.Items)
                .Where(e => e.CreatedByEmail == email && e.IsPaidByDebt && !e.IsDeleted && e.Status != "Rejected")
                .ToListAsync();

            decimal clearedDebt = 0;
            foreach (var e in debtExpenses)
            {
                clearedDebt += e.Items.Sum(i => i.Amount);
            }

            return debtReturns - clearedDebt > 0 ? debtReturns - clearedDebt : 0;
        }
    }
}

