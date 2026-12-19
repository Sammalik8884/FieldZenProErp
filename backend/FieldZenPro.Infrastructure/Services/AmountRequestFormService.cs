using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using FieldZenPro.Application.DTOs.Finance;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Constants;
using FieldZenPro.Domain.Entities;
using FieldZenPro.Domain.Entities.Finance;
using FieldZenPro.Infrastructure.Persistence;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;

namespace FieldZenPro.Infrastructure.Services
{
    public class AmountRequestFormService : IAmountRequestFormService
    {
        private readonly ApplicationDbContext _context;
        private readonly ICurrentUserService _currentUserService;
        private readonly IEmailService _emailService;
        private readonly INotificationService _notificationService;
        private readonly IBlobService _blobService;
        private readonly UserManager<AppUser> _userManager;
        private readonly IDocumentNumberService _docNumbers;
        private readonly ITenantBrandingService _branding;
        private readonly ITenantPermissionService _permissions;
        private readonly IConfiguration _config;
        private readonly ILogger<AmountRequestFormService> _logger;
        private readonly IHrmIntegrationService _hrm;

        public AmountRequestFormService(
            ApplicationDbContext context,
            ICurrentUserService currentUserService,
            IEmailService emailService,
            INotificationService notificationService,
            IBlobService blobService,
            UserManager<AppUser> userManager,
            IDocumentNumberService docNumbers,
            ITenantBrandingService branding,
            ITenantPermissionService permissions,
            IConfiguration config,
            ILogger<AmountRequestFormService> logger,
            IHrmIntegrationService hrm)
        {
            _hrm = hrm;
            _docNumbers = docNumbers;
            _context = context;
            _currentUserService = currentUserService;
            _emailService = emailService;
            _notificationService = notificationService;
            _blobService = blobService;
            _userManager = userManager;
            _branding = branding;
            _permissions = permissions;
            _config = config;
            _logger = logger;
        }

        private string LoginUrl =>
            $"{(_config["App:FrontendBaseUrl"] ?? "https://fieldzenpro.com").TrimEnd('/')}/login";

        // Helper: send in-app bell notification to configured Accounts workflow recipients
        private async Task NotifyAuditorsAsync(int tenantId, string title, string message, int arfId)
        {
            try
            {
                var auditors = await _permissions.GetWorkflowRecipientsAsync(tenantId, "accounts");
                foreach (var auditor in auditors)
                {
                    await _notificationService.CreateNotificationAsync(
                        userId: auditor.Id,
                        title: title,
                        message: message,
                        type: "ARF",
                        targetId: arfId
                    );
                }
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Failed to send in-app ARF notification to accounts recipients for ARF {ArfId}.", arfId);
            }
        }

        // Helper: send in-app bell notification to CEO + workflow stage recipients
        private async Task NotifyStageAndCeoAsync(int tenantId, string stage, string title, string message, int arfId)
        {
            try
            {
                var stageUsers = await _permissions.GetWorkflowRecipientsAsync(tenantId, stage);
                var ceoUsers = string.Equals(stage, "ceo", StringComparison.OrdinalIgnoreCase)
                    ? new List<AppUser>()
                    : await _permissions.GetWorkflowRecipientsAsync(tenantId, "ceo");

                var recipients = stageUsers
                    .Concat(ceoUsers)
                    .GroupBy(u => u.Id)
                    .Select(g => g.First())
                    .ToList();

                foreach (var user in recipients)
                {
                    await _notificationService.CreateNotificationAsync(
                        userId: user.Id,
                        title: title,
                        message: message,
                        type: "ARF",
                        targetId: arfId
                    );
                }
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Failed to send in-app ARF notification for stage {Stage} on ARF {ArfId}.", stage, arfId);
            }
        }

        private AmountRequestFormDto MapToDto(AmountRequestForm entity)
        {
            return new AmountRequestFormDto
            {
                Id = entity.Id,
                CreatedAt = entity.CreatedAt,
                ArfNumber = entity.ArfNumber,
                EmployeeName = entity.EmployeeName,
                EmployeeEmail = entity.EmployeeEmail,
                AdvanceRequested = entity.AdvanceRequested,
                AccountDetail = entity.AccountDetail,
                DateOfFundRequired = entity.DateOfFundRequired,
                SiteId = entity.SiteId,
                SiteName = entity.Site?.Name,
                OfficeId = entity.OfficeId,
                OfficeName = entity.Office?.Name,
                CustomSiteName = entity.CustomSiteName,
                ClientName = entity.ClientName,
                PurposeOfAdvance = entity.PurposeOfAdvance,
                Status = entity.Status,
                DirectorName = entity.DirectorName,
                DirectorApprovalDate = entity.DirectorApprovalDate,
                DirectorComment = entity.DirectorComment,
                CeoName = entity.CeoName,
                CeoApprovalDate = entity.CeoApprovalDate,
                CeoComment = entity.CeoComment,
                AccountsDateOfEntry = entity.AccountsDateOfEntry,
                AccountsDateOfFundReleased = entity.AccountsDateOfFundReleased,
                AccountsReleasedAmount = entity.AccountsReleasedAmount,
                AccountsRemarks = entity.AccountsRemarks,
                Attachments = entity.Attachments.Select(url => _blobService.GenerateSasUrl(url, 1440)).ToList(),
                Payments = entity.Payments?.Select(p => new AmountRequestPaymentDto
                {
                    Id = p.Id,
                    ReleasedDate = p.ReleasedDate,
                    ReleasedAmount = p.ReleasedAmount,
                    ReceivedBy = p.ReceivedBy,
                    ModeOfPayment = p.ModeOfPayment,
                    Remarks = p.Remarks,
                    PaymentSlipUrl = !string.IsNullOrEmpty(p.PaymentSlipUrl) ? _blobService.GenerateSasUrl(p.PaymentSlipUrl, 1440, false) : null
                }).ToList() ?? new List<AmountRequestPaymentDto>()
            };
        }

        public async Task<AmountRequestFormDto> GetByIdAsync(int id)
        {
            var entity = await _context.AmountRequestForms
                .Include(a => a.Site)
                .Include(a => a.Payments)
                .FirstOrDefaultAsync(a => a.Id == id);

            if (entity == null) throw new Exception("Amount Request Form not found");

            return MapToDto(entity);
        }

        public async Task<List<AmountRequestFormDto>> GetAllAsync()
        {
            var role = _currentUserService.Role;
            var email = _currentUserService.Email?.ToLower();

            var query = _context.AmountRequestForms
                .Include(a => a.Site)
                .Include(a => a.Office)
                .Include(a => a.Payments)
                .AsQueryable();

            bool canViewAll = role == "Admin" || role == "Manager" || role == "Project Director" ||
                              role == "Accounts Head" || role == "CEO" || role == "Accounts Assistant" ||
                              await _permissions.HasCapabilityAsync(Capabilities.AccountsAccess) ||
                              await _permissions.HasCapabilityAsync(Capabilities.DirectorApprove) ||
                              await _permissions.HasCapabilityAsync(Capabilities.CeoOverride);

            if (!canViewAll)
            {
                query = query.Where(a => a.EmployeeEmail.ToLower() == email);
            }

            var entities = await query
                .OrderByDescending(a => a.CreatedAt)
                .ToListAsync();

            return entities.Select(MapToDto).ToList();
        }

        public async Task<(List<AmountRequestFormDto> Items, int TotalCount)> GetPagedAsync(int page, int pageSize, string? search, string? status)
        {
            var role = _currentUserService.Role;
            var email = _currentUserService.Email?.ToLower();

            var query = _context.AmountRequestForms.AsNoTracking().AsQueryable();

            bool canViewAll = role == "Admin" || role == "Manager" || role == "Project Director" ||
                              role == "Accounts Head" || role == "CEO" || role == "Accounts Assistant" ||
                              await _permissions.HasCapabilityAsync(Capabilities.AccountsAccess) ||
                              await _permissions.HasCapabilityAsync(Capabilities.DirectorApprove) ||
                              await _permissions.HasCapabilityAsync(Capabilities.CeoOverride);

            if (!canViewAll)
            {
                query = query.Where(a => a.EmployeeEmail != null && a.EmployeeEmail.ToLower() == email);
            }

            if (!string.IsNullOrWhiteSpace(search))
            {
                var s = search.Trim().ToLower();
                query = query.Where(a =>
                    (a.ArfNumber != null && a.ArfNumber.ToLower().Contains(s)) ||
                    (a.EmployeeName != null && a.EmployeeName.ToLower().Contains(s)) ||
                    (a.EmployeeEmail != null && a.EmployeeEmail.ToLower().Contains(s)) ||
                    (a.PurposeOfAdvance != null && a.PurposeOfAdvance.ToLower().Contains(s)) ||
                    (a.ClientName != null && a.ClientName.ToLower().Contains(s)) ||
                    (a.CustomSiteName != null && a.CustomSiteName.ToLower().Contains(s)) ||
                    (a.Site != null && a.Site.Name != null && a.Site.Name.ToLower().Contains(s)) ||
                    (a.Office != null && a.Office.Name != null && a.Office.Name.ToLower().Contains(s)));
            }

            if (!string.IsNullOrWhiteSpace(status) && !string.Equals(status.Trim(), "all", StringComparison.OrdinalIgnoreCase))
            {
                var st = status.Trim().ToLower();
                if (st == "pending")
                {
                    query = query.Where(a => a.Status != null && !a.Status.ToLower().Contains("released") && !a.Status.ToLower().Contains("rejected"));
                }
                else
                {
                    query = query.Where(a => a.Status != null && (a.Status.ToLower() == st || a.Status.ToLower().Contains(st)));
                }
            }

            var totalCount = await query.CountAsync();
            var entities = await query
                .Include(a => a.Site)
                .Include(a => a.Office)
                .Include(a => a.Payments)
                .OrderByDescending(a => a.CreatedAt)
                .Skip((page - 1) * pageSize)
                .Take(pageSize)
                .ToListAsync();

            return (entities.Select(MapToDto).ToList(), totalCount);
        }

        public async Task<List<AmountRequestFormDto>> GetPendingForAccountsAsync()
        {
            var query = _context.AmountRequestForms
                .Include(a => a.Site)
                .Include(a => a.Office)
                .Include(a => a.Payments)
                .Where(a => a.Status.Contains("Approved") || a.Status == "PendingAccounts")
                .AsQueryable();

            var entities = await query
                .OrderByDescending(a => a.UpdatedAt)
                .ToListAsync();

            return entities.Select(MapToDto).ToList();
        }

        public async Task<List<AmountRequestFormDto>> GetHistoryForAccountsAsync()
        {
            var query = _context.AmountRequestForms
                .Include(a => a.Site)
                .Include(a => a.Office)
                .Include(a => a.Payments)
                .Where(a => a.Status.Contains("Released"))
                .AsQueryable();

            var entities = await query
                .OrderByDescending(a => a.CreatedAt)
                .ToListAsync();

            return entities.Select(MapToDto).ToList();
        }

        public async Task<List<AmountRequestFormDto>> GetPartialForAccountsAsync()
        {
            var query = _context.AmountRequestForms
                .Include(a => a.Site)
                .Include(a => a.Office)
                .Include(a => a.Payments)
                .Where(a => a.Status == "Partially Paid")
                .AsQueryable();

            var entities = await query
                .OrderByDescending(a => a.CreatedAt)
                .ToListAsync();

            return entities.Select(MapToDto).ToList();
        }

        public async Task<AmountRequestFormDto> CreateAsync(CreateAmountRequestFormDto dto)
        {
            if (!dto.SiteId.HasValue && !dto.OfficeId.HasValue && string.IsNullOrWhiteSpace(dto.CustomSiteName))
            {
                throw new Exception("You must select a Site, Office, or provide a Custom Site Name.");
            }

            var requestEmail = dto.EmployeeEmail ?? "";
            
            // Debt check logic
            var debtReturns = await _context.ArfReturns
                .Where(r => r.ReturnedByEmail == requestEmail && r.IsDebt)
                .OrderBy(r => r.ReturnDate)
                .ToListAsync();

            var debtExpenses = await _context.Expenses
                .Include(e => e.Items)
                .Where(e => e.CreatedByEmail == requestEmail && e.IsPaidByDebt && !e.IsDeleted && e.Status != "Rejected")
                .ToListAsync();
            
            decimal totalDebtExpenses = debtExpenses.Sum(e => e.Items.Sum(i => i.Amount));
            decimal amountLeftToClear = totalDebtExpenses;
            DateTime? oldestActiveDebtDate = null;

            foreach(var r in debtReturns)
            {
                if (amountLeftToClear >= r.ReturnAmount)
                {
                    amountLeftToClear -= r.ReturnAmount;
                }
                else
                {
                    oldestActiveDebtDate = r.ReturnDate;
                    break;
                }
            }

            if (oldestActiveDebtDate.HasValue && oldestActiveDebtDate.Value < DateTime.UtcNow.AddMonths(-1))
            {
                throw new Exception("You have an outstanding debt older than 1 month. Please clear your debt first before generating a new ARF.");
            }

            var targetUser = await _context.Users.FirstOrDefaultAsync(u => u.Email == requestEmail);
            var targetDesignation = targetUser?.Designation?.ToLower() ?? "";
            
            bool isSiteSupervisor = targetDesignation.Contains("site supervisor") || targetDesignation.Contains("supervisor");
            bool isProjectDirector = targetDesignation.Contains("project director") || targetDesignation.Contains("director");
            bool isEngineer = targetDesignation.Contains("engineer");

            if (requestEmail.Equals(_currentUserService.Email, StringComparison.OrdinalIgnoreCase))
            {
                var roles = _currentUserService.Roles;
                if (roles.Contains("Project Director")) isProjectDirector = true;
                if (roles.Contains("Site Supervisor")) isSiteSupervisor = true;
                if (roles.Contains("Engineer")) isEngineer = true;
            }

            decimal limit = 100000m; 
            if (targetUser?.CustomArfLimit.HasValue == true)
            {
                limit = targetUser.CustomArfLimit.Value;
            }
            else
            {
                if (isProjectDirector) {
                    limit = 500000m;
                } else if (isSiteSupervisor || isEngineer) {
                    limit = 300000m;
                }
            }

            // Check if there is an approved exception request
            var exceptionRequest = await _context.ArfExceptionRequests
                .Where(r => r.EmployeeEmail == requestEmail && r.Status == "Approved" && !r.IsUsed)
                .OrderBy(r => r.CreatedAt)
                .FirstOrDefaultAsync();

            bool bypassLimits = false;
            if (exceptionRequest != null && dto.AdvanceRequested <= exceptionRequest.RequestedAmount)
            {
                bypassLimits = true;
            }

            if (!bypassLimits)
            {
                var oneMonthAgo = DateTime.UtcNow.AddMonths(-1);
                var oldArfs = await _context.AmountRequestForms
                    .Where(a => a.EmployeeEmail == requestEmail && !a.IsDeleted && 
                                a.Status != "Rejected by Director" && a.Status != "Rejected by CEO" && 
                                a.CreatedAt < oneMonthAgo)
                    .ToListAsync();

                foreach (var oldArf in oldArfs)
                {
                    // Ignore ARFs generated to cover excess/already incurred expenses
                    if (!string.IsNullOrEmpty(oldArf.PurposeOfAdvance) && 
                        (oldArf.PurposeOfAdvance.ToLower().Contains("excess amount") || 
                         oldArf.PurposeOfAdvance.ToLower().Contains("this expense has been done")))
                    {
                        continue;
                    }

                    var hasExpenses = await _context.Expenses
                        .AnyAsync(e => e.AmountRequestFormId == oldArf.Id && !e.IsDeleted && e.Status != "Rejected");
                    if (!hasExpenses)
                    {
                        throw new Exception($"Cannot create new ARF. You have a previous ARF ({oldArf.ArfNumber}) older than one month without any submitted expenses. Please upload the previous expenses to generate a new ARF.");
                    }
                }

                var activeArfs = await _context.AmountRequestForms
                    .Where(a => a.EmployeeEmail == requestEmail && !a.IsDeleted && 
                                a.Status != "Rejected by Director" && a.Status != "Rejected by CEO")
                    .ToListAsync();

                decimal consumedLimit = 0;
                foreach (var arf in activeArfs)
                {
                    var acceptedExpenseItems = await _context.Expenses
                        .Where(e => e.AmountRequestFormId == arf.Id && !e.IsDeleted && e.Status == "Accepted")
                        .SelectMany(e => e.Items)
                        .ToListAsync();

                    decimal acceptedAmount = acceptedExpenseItems.Sum(i => i.Amount);
                    decimal unsettled = arf.AdvanceRequested - acceptedAmount;
                    if (unsettled > 0)
                    {
                        consumedLimit += unsettled;
                    }
                }

                decimal availableLimit = limit - consumedLimit;
                if (dto.AdvanceRequested > availableLimit)
                {
                    throw new Exception($"ARF Limit Exceeded! Your maximum limit is {limit:N0}. You have {consumedLimit:N0} in unsettled ARFs. Available limit: {availableLimit:N0}. Requested: {dto.AdvanceRequested:N0}.");
                }
            }
            else if (bypassLimits && exceptionRequest != null)
            {
                // Consume the exception request
                exceptionRequest.IsUsed = true;
                exceptionRequest.UpdatedAt = DateTime.UtcNow;
                _context.ArfExceptionRequests.Update(exceptionRequest);
            }

            var arfTenantId = _currentUserService.TenantId ?? throw new UnauthorizedAccessException("Tenant context required.");
            var rawArfPrefix = (await _branding.GetForTenantAsync(arfTenantId)).ArfPrefix;
            var arfPrefix = string.IsNullOrWhiteSpace(rawArfPrefix) ? "ARF" : rawArfPrefix.Trim();
            // Atomic counter: the first time it continues after the highest existing ARF id (same numbers as before).
            var arfSeq = await _docNumbers.NextAsync(arfTenantId, "ARF", "", async () => (long)(await _context.AmountRequestForms.MaxAsync(a => (int?)a.Id) ?? 0));
            string arfNumber = $"{arfPrefix}{arfSeq:D5}";

            var userId = _currentUserService.UserId;
            var currentUser = await _context.Users.FindAsync(userId);
            var designation = currentUser?.Designation?.ToLower() ?? "";

            var isManager = _currentUserService.Roles.Contains("Manager") || 
                            _currentUserService.Roles.Contains("Admin") ||
                            _currentUserService.Roles.Contains("Project Director") ||
                            designation == "manager" || 
                            designation == "project director" ||
                            designation == "director" ||
                            await _permissions.HasCapabilityAsync(Capabilities.DirectorApprove) ||
                            await _permissions.HasCapabilityAsync(Capabilities.CeoOverride);

            var entity = new AmountRequestForm
            {
                ArfNumber = arfNumber,
                EmployeeName = dto.EmployeeName,
                EmployeeEmail = dto.EmployeeEmail,
                AdvanceRequested = dto.AdvanceRequested,
                AccountDetail = dto.AccountDetail,
                DateOfFundRequired = dto.DateOfFundRequired,
                SiteId = dto.SiteId,
                OfficeId = dto.OfficeId,
                CustomSiteName = dto.CustomSiteName,
                ClientName = dto.ClientName,
                PurposeOfAdvance = dto.PurposeOfAdvance,
                Status = isManager ? "Waiting for CEO Approval" : "Waiting for Director Approval"
            };

            _context.AmountRequestForms.Add(entity);
            await _context.SaveChangesAsync();

            if (dto.ProcurementId.HasValue)
            {
                var proc = await _context.ProcurementRequests.FindAsync(dto.ProcurementId.Value);
                if (proc != null)
                {
                    proc.AmountRequestFormId = entity.Id;
                    proc.Status = "ARFCreated";
                    proc.UpdatedAt = DateTime.UtcNow;
                    // If the logged in user is creating it, it's the Procurement Head
                    proc.ProcurementHeadEmail = entity.EmployeeEmail;
                    await _context.SaveChangesAsync();
                }
            }

            if (!isManager)
            {
                // Send Email to Director workflow recipients
                try
                {
                    var directorEmails = await _permissions.GetWorkflowEmailsAsync(arfTenantId, "director");
                    string subject = $"New Amount Advance Request from {entity.EmployeeName}";
                    string body = $"<p>A new amount advance request of {entity.AdvanceRequested} has been submitted by {entity.EmployeeName}.</p><p><strong>Account Details:</strong> {entity.AccountDetail}</p><p>Please log in to approve or reject.</p><br/><p><a href=\"{LoginUrl}\">Click here to log in to the system</a></p>";
                    foreach (var directorEmail in directorEmails)
                    {
                        try { await _emailService.SendEmailAsync(directorEmail, subject, body); }
                        catch (Exception ex) { _logger.LogWarning(ex, "Failed to send Director ARF email to {Email}.", directorEmail); }
                    }
                }
                catch (Exception ex) { _logger.LogWarning(ex, "Failed to resolve Director ARF emails."); }

                var arfSettings = await _branding.GetForTenantAsync(arfTenantId);
                var arfCurrency = string.IsNullOrWhiteSpace(arfSettings.Currency) ? "PKR" : arfSettings.Currency.Trim().ToUpperInvariant();
                // In-App notification to CEO + Director
                await NotifyStageAndCeoAsync(
                    arfTenantId,
                    "director",
                    "New Amount Request Submitted",
                    $"{entity.EmployeeName} submitted a new ARF ({entity.ArfNumber}) for {arfCurrency} {entity.AdvanceRequested}. Awaiting your approval.",
                    entity.Id
                );

                // Notify Accounts for info
                await SendAccountsArfEmailAsync(entity, $"A new amount advance request of {arfCurrency} {entity.AdvanceRequested} has been submitted by {entity.EmployeeName}. This is for your information only; it is currently waiting for Director approval.");

                await NotifyAuditorsAsync(
                    arfTenantId,
                    "Amount Request Notification",
                    $"{entity.EmployeeName} submitted a new ARF ({entity.ArfNumber}) for {arfCurrency} {entity.AdvanceRequested}. Awaiting Director approval.",
                    entity.Id
                );
            }
            else
            {
                // Auto-approved by Director, now it goes to CEO
                try
                {
                    var ceoEmails = await _permissions.GetWorkflowEmailsAsync(arfTenantId, "ceo");
                    string subject = $"Amount Advance Request Approval Required - {entity.EmployeeName}";
                    string body = $"<p>An amount advance request of {entity.AdvanceRequested} by {entity.EmployeeName} has been automatically approved by the Director and requires your approval.</p><p><strong>Account Details:</strong> {entity.AccountDetail}</p><br/><p><a href=\"{LoginUrl}\">Click here to log in to the system</a></p>";
                    foreach (var ceoEmail in ceoEmails)
                    {
                        try { await _emailService.SendEmailAsync(ceoEmail, subject, body); }
                        catch (Exception ex) { _logger.LogWarning(ex, "Failed to send CEO ARF email to {Email}.", ceoEmail); }
                    }
                }
                catch (Exception ex) { _logger.LogWarning(ex, "Failed to resolve CEO ARF emails."); }

                var arfSettings = await _branding.GetForTenantAsync(arfTenantId);
                var arfCurrency = string.IsNullOrWhiteSpace(arfSettings.Currency) ? "PKR" : arfSettings.Currency.Trim().ToUpperInvariant();
                // In-App notification to CEO
                try
                {
                    var ceos = await _permissions.GetWorkflowRecipientsAsync(arfTenantId, "ceo");
                    foreach (var ceo in ceos)
                    {
                        await _notificationService.CreateNotificationAsync(
                            userId: ceo.Id,
                            title: "ARF Pending Your Approval",
                            message: $"ARF {entity.ArfNumber} by {entity.EmployeeName} ({arfCurrency} {entity.AdvanceRequested}) has been automatically approved by the Director and is awaiting your approval.",
                            type: "ARF",
                            targetId: entity.Id
                        );
                    }
                }
                catch (Exception ex) { _logger.LogWarning(ex, "Failed to send CEO in-app notification for ARF {ArfId}.", entity.Id); }

                // Notify Accounts for info
                await SendAccountsArfEmailAsync(entity, $"A new amount advance request of {arfCurrency} {entity.AdvanceRequested} has been submitted by {entity.EmployeeName}. This is for your information only; it is currently waiting for CEO approval.");

                await NotifyAuditorsAsync(
                    arfTenantId,
                    "Amount Request Notification",
                    $"{entity.EmployeeName} submitted ARF {entity.ArfNumber} for {arfCurrency} {entity.AdvanceRequested}. Awaiting CEO approval.",
                    entity.Id
                );
            }

            return await GetByIdAsync(entity.Id);
        }

        public async Task<AmountRequestFormDto> ApproveAsync(int id, ApproveAmountRequestDto dto)
        {
            var entity = await _context.AmountRequestForms.FirstOrDefaultAsync(a => a.Id == id);
            if (entity == null) throw new Exception("Form not found");

            var arfTenantId = entity.TenantId > 0 ? entity.TenantId : (_currentUserService.TenantId ?? 0);
            var arfSettings = await _branding.GetForTenantAsync(arfTenantId);
            var arfCurrency = string.IsNullOrWhiteSpace(arfSettings.Currency) ? "PKR" : arfSettings.Currency.Trim().ToUpperInvariant();

            if (dto.ApproverRole == "Director")
            {
                if (!await _permissions.HasCapabilityAsync(Capabilities.DirectorApprove) &&
                    !await _permissions.HasCapabilityAsync(Capabilities.CeoOverride))
                {
                    throw new UnauthorizedAccessException("You are not authorized to approve ARFs as Director.");
                }

                entity.DirectorName = dto.ApproverName;
                entity.DirectorApprovalDate = DateTime.UtcNow;
                entity.DirectorComment = dto.Comment;

                if (dto.IsApproved)
                {
                    // Every ARF must go through CEO after Director — no amount condition
                    entity.Status = "Waiting for CEO Approval";
                    try
                    {
                        var ceoEmails = await _permissions.GetWorkflowEmailsAsync(arfTenantId, "ceo");
                        string subject = $"Amount Advance Request Approval Required - {entity.EmployeeName}";
                        string body = $"<p>An amount advance request of {entity.AdvanceRequested} by {entity.EmployeeName} has been approved by the Director and requires your approval.</p><p><strong>Account Details:</strong> {entity.AccountDetail}</p><br/><p><a href=\"{LoginUrl}\">Click here to log in to the system</a></p>";
                        foreach (var ceoEmail in ceoEmails)
                        {
                            try { await _emailService.SendEmailAsync(ceoEmail, subject, body); }
                            catch (Exception ex) { _logger.LogWarning(ex, "Failed to send CEO ARF email to {Email}.", ceoEmail); }
                        }
                    }
                    catch (Exception ex) { _logger.LogWarning(ex, "Failed to resolve CEO ARF emails."); }

                    try
                    {
                        var ceos = await _permissions.GetWorkflowRecipientsAsync(arfTenantId, "ceo");
                        foreach (var ceo in ceos)
                        {
                            await _notificationService.CreateNotificationAsync(
                                userId: ceo.Id,
                                title: "ARF Pending Your Approval",
                                message: $"ARF {entity.ArfNumber} by {entity.EmployeeName} ({arfCurrency} {entity.AdvanceRequested}) has been approved by the Director and is awaiting your approval.",
                                type: "ARF",
                                targetId: entity.Id
                            );
                        }
                    }
                    catch (Exception ex) { _logger.LogWarning(ex, "Failed to send CEO in-app notification for ARF {ArfId}.", entity.Id); }
                }
                else
                {
                    entity.Status = "Rejected by Director";
                }
            }
            else if (dto.ApproverRole == "CEO")
            {
                if (!await _permissions.HasCapabilityAsync(Capabilities.CeoOverride))
                {
                    throw new UnauthorizedAccessException("You are not authorized to approve ARFs as CEO.");
                }

                entity.CeoName = dto.ApproverName;
                entity.CeoApprovalDate = DateTime.UtcNow;
                entity.CeoComment = dto.Comment;

                if (dto.IsApproved)
                {
                    entity.Status = "Approved - Ready for Accounts";
                    await SendAccountsArfEmailAsync(entity, $"An amount advance request of {entity.AdvanceRequested} by {entity.EmployeeName} has been fully approved and is ready for release.");

                    await NotifyAuditorsAsync(
                        arfTenantId,
                        "ARF Ready for Release",
                        $"ARF {entity.ArfNumber} by {entity.EmployeeName} ({arfCurrency} {entity.AdvanceRequested}) has been approved by the CEO and is ready for release.",
                        entity.Id
                    );
                }
                else
                {
                    entity.Status = "Rejected by CEO";
                }
            }

            await _context.SaveChangesAsync();
            return await GetByIdAsync(entity.Id);
        }

        public async Task<AmountRequestFormDto> ReleaseAmountAsync(int id, AccountsReleaseAmountDto dto, List<Microsoft.AspNetCore.Http.IFormFile>? paymentSlips)
        {
            if (dto.ChequeId.HasValue)
            {
                var cheque = await _context.Cheques.Include(c => c.Payments).FirstOrDefaultAsync(c => c.Id == dto.ChequeId.Value);
                if (cheque == null || cheque.IsDeleted || !cheque.IsActive)
                    throw new Exception("Invalid or inactive cheque selected.");
                
                var usedAmount = cheque.Payments.Sum(p => p.ReleasedAmount);
                var remainingBalance = cheque.InitialAmount - usedAmount;

                if (dto.ReleasedAmount > remainingBalance)
                {
                    throw new Exception($"Cheque limit exceeded. Remaining balance is {remainingBalance}.");
                }
            }
            else if (paymentSlips == null || paymentSlips.Count == 0)
            {
                throw new Exception("At least one Payment Slip attachment or a Cheque is required to release the amount.");
            }

            var entity = await _context.AmountRequestForms.Include(a => a.Site).FirstOrDefaultAsync(a => a.Id == id);
            if (entity == null) throw new Exception("Form not found");

            var fileUrls = new List<string>();
            if (paymentSlips != null)
            {
                foreach (var paymentSlip in paymentSlips)
                {
                    var fileName = $"paymentslip_{id}_{Guid.NewGuid()}_{paymentSlip.FileName}";
                    var fileUrl = await _blobService.UploadAsync(paymentSlip, fileName);
                    fileUrls.Add(fileUrl);
                }
            }
            
            var serializedUrls = System.Text.Json.JsonSerializer.Serialize(fileUrls);

            entity.AccountsDateOfEntry ??= dto.DateOfEntry;
            entity.AccountsDateOfFundReleased = dto.DateOfFundReleased;
            entity.AccountsReleasedAmount = (entity.AccountsReleasedAmount ?? 0) + dto.ReleasedAmount;
            entity.AccountsRemarks = dto.Remarks;
            
            bool isFullRelease = entity.AccountsReleasedAmount >= entity.AdvanceRequested;
            entity.Status = isFullRelease ? "Released" : "Partially Paid";

            var payment = new AmountRequestPayment
            {
                AmountRequestFormId = id,
                ReleasedDate = dto.DateOfFundReleased,
                ReleasedAmount = dto.ReleasedAmount,
                ReceivedBy = entity.EmployeeName,
                ModeOfPayment = dto.ChequeId.HasValue ? "Cheque" : "Transfer",
                Remarks = "Auto-generated from Release Details: " + dto.Remarks,
                PaymentSlipUrl = serializedUrls,
                ChequeId = dto.ChequeId
            };
            _context.AmountRequestPayments.Add(payment);

            try
            {
                if (!string.IsNullOrEmpty(entity.EmployeeEmail))
                {
                    try 
                    {
                        string paymentType = isFullRelease ? "fully" : "partially";
                        string subject = $"Amount Request {char.ToUpper(paymentType[0]) + paymentType.Substring(1)} Released - {entity.EmployeeName}";
                        string body = $"<p>Dear {entity.EmployeeName},</p><p>Your ARF is approved. ARF Number is <strong>{entity.ArfNumber}</strong>.</p><p>Your amount advance request of {entity.AdvanceRequested} has been {paymentType} released (Amount released in this transaction: {dto.ReleasedAmount}). Please add your expenses against this ARF Number.</p><p>Remarks: {dto.Remarks}</p>";
                        await _emailService.SendEmailAsync(entity.EmployeeEmail, subject, body);
                    }
                    catch (Exception) { }
                    
                    try
                    {
                        var tenantId = _currentUserService.TenantId;
                        var user = tenantId.HasValue
                            ? await _context.Users.FirstOrDefaultAsync(u => u.Email == entity.EmployeeEmail && u.TenantId == tenantId.Value)
                            : await _context.Users.FirstOrDefaultAsync(u => u.Email == entity.EmployeeEmail);
                            
                        if (user != null)
                        {
                            var relSettings = await _branding.GetForTenantAsync(entity.TenantId > 0 ? entity.TenantId : (tenantId ?? 0));
                            var relCurrency = string.IsNullOrWhiteSpace(relSettings.Currency) ? "PKR" : relSettings.Currency.Trim().ToUpperInvariant();
                            string siteNameStr = entity.Site?.Name ?? entity.CustomSiteName ?? "N/A";
                            await _notificationService.CreateNotificationAsync(
                                user.Id,
                                "Amount Released",
                                $"Your payment has been released. ARF Number: {entity.ArfNumber}, Amount: {relCurrency} {dto.ReleasedAmount}, Site: {siteNameStr}",
                                "ArfReleased",
                                entity.Id
                            );
                        }
                    }
                    catch (Exception) { }
                }
            }
            catch (Exception) { }

            await _context.SaveChangesAsync();
            await _hrm.OnArfPaymentAsync(entity.Id); // reconciles a linked HRM voucher (never throws)
            return await GetByIdAsync(entity.Id);
        }

        public async Task DeletePaymentAsync(int id, int paymentId)
        {
            var payment = await _context.AmountRequestPayments.FirstOrDefaultAsync(p => p.Id == paymentId && p.AmountRequestFormId == id);
            if (payment == null) throw new Exception("Payment not found");

            var form = await _context.AmountRequestForms.FindAsync(id);
            if (form != null)
            {
                form.AccountsReleasedAmount = (form.AccountsReleasedAmount ?? 0) - payment.ReleasedAmount;
                if (form.AccountsReleasedAmount <= 0) {
                    form.AccountsReleasedAmount = 0;
                    form.Status = "Approved - Ready for Accounts (Returned)"; 
                } else if (form.AccountsReleasedAmount < form.AdvanceRequested) {
                    form.Status = "Partially Paid";
                } else {
                    form.Status = "Released";
                }
                form.UpdatedAt = DateTime.UtcNow;
            }

            _context.AmountRequestPayments.Remove(payment);
            await _context.SaveChangesAsync();
        }

        public async Task<AmountRequestFormDto> UpdatePaymentAsync(int id, int paymentId, CreateAmountRequestPaymentDto dto)
        {
            var payment = await _context.AmountRequestPayments.FirstOrDefaultAsync(p => p.Id == paymentId && p.AmountRequestFormId == id);
            if (payment == null) throw new Exception("Payment not found");

            if (dto.ChequeId.HasValue)
            {
                var cheque = await _context.Cheques.Include(c => c.Payments).FirstOrDefaultAsync(c => c.Id == dto.ChequeId.Value);
                if (cheque == null || cheque.IsDeleted || !cheque.IsActive)
                    throw new Exception("Invalid or inactive cheque selected.");
                
                var usedAmount = cheque.Payments.Where(p => p.Id != paymentId).Sum(p => p.ReleasedAmount);
                var remainingBalance = cheque.InitialAmount - usedAmount;

                if (dto.ReleasedAmount > remainingBalance)
                {
                    throw new Exception($"Cheque limit exceeded. Remaining balance is {remainingBalance}.");
                }
            }

            var form = await _context.AmountRequestForms.FindAsync(id);
            if (form != null)
            {
                form.AccountsReleasedAmount = (form.AccountsReleasedAmount ?? 0) - payment.ReleasedAmount + dto.ReleasedAmount;
                if (form.AccountsReleasedAmount <= 0) {
                    form.AccountsReleasedAmount = 0;
                    form.Status = "Approved - Ready for Accounts (Returned)"; 
                } else if (form.AccountsReleasedAmount < form.AdvanceRequested) {
                    form.Status = "Partially Paid";
                } else {
                    form.Status = "Released";
                }
                form.UpdatedAt = DateTime.UtcNow;
            }

            payment.ReleasedDate = dto.ReleasedDate;
            payment.ReleasedAmount = dto.ReleasedAmount;
            payment.ReceivedBy = dto.ReceivedBy;
            payment.ModeOfPayment = dto.ChequeId.HasValue ? "Cheque" : dto.ModeOfPayment;
            payment.Remarks = dto.Remarks;
            payment.ChequeId = dto.ChequeId;

            await _context.SaveChangesAsync();
            return await GetByIdAsync(id);
        }

        public async Task<AmountRequestFormDto> AddPaymentAsync(int id, CreateAmountRequestPaymentDto dto)
        {
            var entity = await _context.AmountRequestForms.FirstOrDefaultAsync(a => a.Id == id);
            if (entity == null) throw new Exception("Form not found");

            if (dto.ChequeId.HasValue)
            {
                var cheque = await _context.Cheques.Include(c => c.Payments).FirstOrDefaultAsync(c => c.Id == dto.ChequeId.Value);
                if (cheque == null || cheque.IsDeleted || !cheque.IsActive)
                    throw new Exception("Invalid or inactive cheque selected.");
                
                var usedAmount = cheque.Payments.Sum(p => p.ReleasedAmount);
                var remainingBalance = cheque.InitialAmount - usedAmount;

                if (dto.ReleasedAmount > remainingBalance)
                {
                    throw new Exception($"Cheque limit exceeded. Remaining balance is {remainingBalance}.");
                }
            }

            var payment = new AmountRequestPayment
            {
                AmountRequestFormId = id,
                ReleasedDate = dto.ReleasedDate,
                ReleasedAmount = dto.ReleasedAmount,
                ReceivedBy = dto.ReceivedBy,
                ModeOfPayment = dto.ChequeId.HasValue ? "Cheque" : dto.ModeOfPayment,
                Remarks = dto.Remarks,
                ChequeId = dto.ChequeId
            };

            _context.AmountRequestPayments.Add(payment);
            await _context.SaveChangesAsync();
            await _hrm.OnArfPaymentAsync(id); // reconciles a linked HRM voucher (never throws)

            return await GetByIdAsync(id);
        }

        public async Task<AmountRequestFormDto> UploadAttachmentAsync(int id, Microsoft.AspNetCore.Http.IFormFile file)
        {
            var entity = await _context.AmountRequestForms.FindAsync(id);
            if (entity == null)
                throw new Exception("Form not found");

            var fileName = $"arf_{id}_{Guid.NewGuid()}_{file.FileName}";
            var fileUrl = await _blobService.UploadAsync(file, fileName);

            var attachments = entity.Attachments;
            attachments.Add(fileUrl);
            entity.Attachments = attachments;

            await _context.SaveChangesAsync();
            return MapToDto(entity);
        }

        public async Task DeleteAsync(int id)
        {
            var entity = await _context.AmountRequestForms.FirstOrDefaultAsync(a => a.Id == id);
            if (entity != null)
            {
                var userId = _currentUserService.UserId;
                var currentUser = await _context.Users.FindAsync(userId);
                var designation = currentUser?.Designation?.ToLower() ?? "";

                var isManagerOrAdmin = _currentUserService.Roles.Contains("Manager") || 
                                       _currentUserService.Roles.Contains("Admin") ||
                                       _currentUserService.Roles.Contains("Project Director") ||
                                       _currentUserService.Roles.Contains("CEO") ||
                                       designation == "manager" || 
                                       designation == "project director" ||
                                       designation == "director" ||
                                       designation == "ceo";

                if (!isManagerOrAdmin)
                {
                    if (entity.Status != "Waiting for Director Approval" && !entity.Status.Contains("Rejected"))
                    {
                        throw new Exception("You cannot delete an ARF that has already been approved or processed.");
                    }
                }

                entity.IsDeleted = true;
                await _context.SaveChangesAsync();
            }
        }

        public async Task BulkDeleteAsync(List<int> ids)
        {
            var userId = _currentUserService.UserId;
            var currentUser = await _context.Users.FindAsync(userId);
            var designation = currentUser?.Designation?.ToLower() ?? "";

            var isManagerOrAdmin = _currentUserService.Roles.Contains("Manager") || 
                                   _currentUserService.Roles.Contains("Admin") ||
                                   _currentUserService.Roles.Contains("Project Director") ||
                                   _currentUserService.Roles.Contains("CEO") ||
                                   designation == "manager" || 
                                   designation == "project director" ||
                                   designation == "director" ||
                                   designation == "ceo";

            var entities = await _context.AmountRequestForms.Where(a => ids.Contains(a.Id)).ToListAsync();
            foreach (var entity in entities)
            {
                if (!isManagerOrAdmin)
                {
                    if (entity.Status != "Waiting for Director Approval" && !entity.Status.Contains("Rejected"))
                    {
                        throw new Exception($"You cannot delete ARF #{entity.Id} because it has already been approved or processed.");
                    }
                }
                entity.IsDeleted = true;
            }
            await _context.SaveChangesAsync();
        }

        private async Task SendAccountsArfEmailAsync(AmountRequestForm entity, string subjectTemplate)
        {
            try
            {
                var siteName = entity.CustomSiteName;
                if (string.IsNullOrEmpty(siteName) && entity.SiteId.HasValue)
                {
                    var site = await _context.Sites.FindAsync(entity.SiteId);
                    if (site != null) siteName = site.Name;
                }

                var officeName = "";
                if (entity.OfficeId.HasValue)
                {
                    var office = await _context.Offices.FindAsync(entity.OfficeId);
                    if (office != null) officeName = office.Name;
                }

                var location = !string.IsNullOrEmpty(siteName) ? $"Site: {siteName}" : (!string.IsNullOrEmpty(officeName) ? $"Office: {officeName}" : "N/A");

                var currentUser = await _context.Users.FirstOrDefaultAsync(u => u.Email == entity.EmployeeEmail);
                var designation = currentUser?.Designation ?? "N/A";

                var tenantId = entity.TenantId > 0 ? entity.TenantId : (_currentUserService.TenantId ?? 0);
                var arfSettings = await _branding.GetForTenantAsync(tenantId);
                var arfCurrency = string.IsNullOrWhiteSpace(arfSettings.Currency) ? "PKR" : arfSettings.Currency.Trim().ToUpperInvariant();
                var tzLabel = string.IsNullOrWhiteSpace(arfSettings.TimeZone) ? "Asia/Karachi" : arfSettings.TimeZone.Trim();
                var localTime = FieldZenPro.Application.Common.CountryProfileHelper.ConvertFromUtc(entity.CreatedAt, tzLabel);

                string body = $@"<p>{subjectTemplate}</p>
                    <br/>
                    <p><strong>ARF Number:</strong> {entity.ArfNumber}</p>
                    <p><strong>Requestee Name:</strong> <mark>{entity.EmployeeName}</mark></p>
                    <p><strong>Requestee Designation/Department:</strong> <mark>{designation}</mark></p>
                    <p><strong>Location:</strong> <mark>{location}</mark></p>
                    <p><strong>Amount Requested:</strong> {arfCurrency} {entity.AdvanceRequested}</p>
                    <p><strong>Account Details:</strong> {entity.AccountDetail}</p>
                    <p><strong>Current Status:</strong> {entity.Status}</p>
                    <p><strong>Requested Time:</strong> {localTime:g} ({tzLabel})</p>
                    <br/>
                    <p><a href='{LoginUrl}'>Click here to log in to the system</a></p>";

                string subject = $"Amount Request Notification - {entity.EmployeeName} ({entity.ArfNumber})";

                var recipients = await _permissions.GetWorkflowEmailsAsync(tenantId, "accounts");
                foreach (var recipient in recipients)
                {
                    try
                    {
                        await _emailService.SendEmailAsync(recipient, subject, body);
                    }
                    catch (Exception ex)
                    {
                        _logger.LogWarning(ex, "Failed to send accounts ARF email to {Recipient} for ARF {ArfNumber}.", recipient, entity.ArfNumber);
                    }
                }
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "SendAccountsArfEmailAsync setup error for ARF {ArfId}.", entity.Id);
            }
        }
    }
}
