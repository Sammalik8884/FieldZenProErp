using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using FieldZenPro.Application.DTOs.Finance;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Entities;
using FieldZenPro.Domain.Entities.Finance;
using FieldZenPro.Domain.Entities.HR;
using FieldZenPro.Infrastructure.Persistence;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;

namespace FieldZenPro.Infrastructure.Services.Finance
{
    public class HrmIntegrationService : IHrmIntegrationService
    {
        private static readonly JsonSerializerOptions Json = new() { PropertyNameCaseInsensitive = true, PropertyNamingPolicy = JsonNamingPolicy.CamelCase };
        private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(60) };

        private readonly ApplicationDbContext _db;
        private readonly ICurrentUserService _currentUser;
        private readonly IDocumentNumberService _docNumbers;
        private readonly ITenantBrandingService _branding;
        private readonly IConfiguration _config;
        private readonly IHttpContextAccessor _httpContextAccessor;
        private readonly ILogger<HrmIntegrationService> _logger;

        public HrmIntegrationService(
            ApplicationDbContext db,
            ICurrentUserService currentUser,
            IDocumentNumberService docNumbers,
            ITenantBrandingService branding,
            IConfiguration config,
            IHttpContextAccessor httpContextAccessor,
            ILogger<HrmIntegrationService> logger)
        {
            _db = db;
            _currentUser = currentUser;
            _docNumbers = docNumbers;
            _branding = branding;
            _config = config;
            _httpContextAccessor = httpContextAccessor;
            _logger = logger;
        }

        private int TenantId => _currentUser.TenantId ?? throw new UnauthorizedAccessException("Tenant context required.");
        private string ProductKey => _config["HrmIntegration:ProductKey"] ?? "mytecherp";

        // ═════════════════════════ Status ═════════════════════════
        public async Task<HrmStatusDto> GetStatusAsync()
        {
            var tid = TenantId;
            var tenant = await _db.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == tid);
            var conn = await _db.HrmTenantConnections.AsNoTracking().FirstOrDefaultAsync();
            var vouchers = await _db.HrmFinancialVouchers.AsNoTracking().Include(v => v.Lines)
                .OrderByDescending(v => v.Id).Take(50).ToListAsync();
            var all = await _db.HrmFinancialVouchers.AsNoTracking().ToListAsync();

            var dto = new HrmStatusDto
            {
                IsConnected = conn is { IsConnected: true },
                TenantId = tid,
                TenantName = tenant?.CompanyName ?? string.Empty,
                HrmCompanyId = conn?.HrmCompanyId,
                HrmCompanyName = conn?.HrmCompanyName,
                HrmApiBaseUrl = conn?.HrmApiBaseUrl ?? (_config["HrmIntegration:DefaultApiUrl"] ?? string.Empty).TrimEnd('/'),
                HrmFrontendUrl = conn?.HrmFrontendUrl ?? (_config["HrmIntegration:DefaultFrontendUrl"] ?? string.Empty).TrimEnd('/'),
                ServerDefaultsConfigured = !string.IsNullOrWhiteSpace(_config["HrmIntegration:DefaultApiUrl"])
                    && !string.IsNullOrWhiteSpace(_config["HrmIntegration:BootstrapKey"]),
                ConnectedAt = conn?.ConnectedAt,
                LastSyncedAt = conn?.LastSyncedAt,
                LastSyncSummary = conn?.LastSyncSummary,
                ErpEmployeeCount = await _db.EmployeeInfos.CountAsync(e => e.IsActive),
                ErpOfficeCount = await _db.Offices.CountAsync(),
                Vouchers = vouchers.Select(MapVoucher).ToList(),
                Summary = new HrmFinanceSummaryDto
                {
                    VoucherCount = all.Count,
                    TotalGrossPosted = all.Where(v => v.EventType == "PAYROLL_RUN_FINALIZED").Sum(v => v.GrossAmount),
                    TotalNetPayable = all.Sum(v => v.NetPayableAmount),
                    TotalStatutoryLiabilities = all.Sum(v => v.StatutoryLiabilitiesAmount),
                    TotalRecoveries = all.Sum(v => v.RecoveriesAmount),
                    PendingDisbursement = all.Sum(v => Math.Max(0m, v.NetPayableAmount - v.DisbursedAmount)),
                    Disbursed = all.Sum(v => v.DisbursedAmount),
                    PendingVouchers = all.Count(v => v.PaymentStatus is "PostedPendingDisbursement" or "PartiallyReleased"),
                    DisbursedVouchers = all.Count(v => v.PaymentStatus is "DisbursedAndReconciled" or "SettledZeroNet"),
                    AdvancesAndLoansReceivable = all.Where(v => v.EventType is "ADVANCE_APPROVED" or "LOAN_ISSUED").Sum(v => v.NetPayableAmount)
                }
            };

            if (conn is { IsConnected: true })
            {
                try
                {
                    using var req = new HttpRequestMessage(HttpMethod.Get, conn.HrmApiBaseUrl.TrimEnd('/') + "/api/auth/me");
                    using var cts = new System.Threading.CancellationTokenSource(TimeSpan.FromSeconds(4));
                    using var resp = await Http.SendAsync(req, cts.Token);
                    // any HTTP answer (even 401) proves the HRM server is up
                    dto.HrmReachable = (int)resp.StatusCode < 500;
                }
                catch (Exception ex)
                {
                    dto.HrmReachable = false;
                    dto.HrmError = "Enterprise HRM is not reachable: " + ex.Message;
                }
            }
            return dto;
        }

        // ═════════════════════════ Connect / provision ═════════════════════════
        public async Task<HrmStatusDto> ConnectAsync(HrmConnectRequestDto? dto = null)
        {
            var tid = TenantId;
            var tenant = await _db.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == tid)
                ?? throw new InvalidOperationException("Company not found.");
            var settings = await _db.TenantSettings.AsNoTracking().FirstOrDefaultAsync();
            var existingConn = await _db.HrmTenantConnections.AsNoTracking().FirstOrDefaultAsync();

            var apiUrl = FirstNonEmpty(dto?.HrmApiBaseUrl, existingConn?.HrmApiBaseUrl, _config["HrmIntegration:DefaultApiUrl"]).TrimEnd('/');
            var frontUrl = FirstNonEmpty(dto?.HrmFrontendUrl, existingConn?.HrmFrontendUrl, _config["HrmIntegration:DefaultFrontendUrl"], apiUrl).TrimEnd('/');
            var bootstrap = FirstNonEmpty(dto?.BootstrapKey, _config["HrmIntegration:BootstrapKey"]);
            if (string.IsNullOrWhiteSpace(apiUrl) || string.IsNullOrWhiteSpace(bootstrap))
                throw new InvalidOperationException("Enter the remote Enterprise HRM Server API URL and Bootstrap Key in Remote Server Settings (or configure HrmIntegration:DefaultApiUrl / BootstrapKey in Azure App Settings).");

            var detectedApiOrigin = DetectCurrentApiOrigin();
            var detectedFrontendOrigin = DetectCurrentFrontendOrigin();
            var erpPublicApiUrl = FirstNonEmpty(dto?.ErpPublicApiUrl, _config["HrmIntegration:ErpPublicApiUrl"], detectedApiOrigin, "http://localhost:5269").TrimEnd('/');
            var erpFrontendUrl = FirstNonEmpty(dto?.ErpFrontendUrl, _config["HrmIntegration:ErpFrontendUrl"], _config["App:FrontendBaseUrl"], detectedFrontendOrigin, "http://localhost:5173").TrimEnd('/');

            var body = JsonSerializer.Serialize(new
            {
                targetProduct = ProductKey,
                externalTenantId = tid.ToString(),
                companyName = tenant.CompanyName,
                address = tenant.City,
                phone = tenant.ContactPhone,
                email = tenant.ContactEmail,
                currency = settings?.Currency ?? "PKR",
                erpBaseApiUrl = erpPublicApiUrl,
                erpFrontendUrl = erpFrontendUrl
            }, Json);

            using var req = new HttpRequestMessage(HttpMethod.Post, apiUrl + "/api/integrations/provision")
            {
                Content = new StringContent(body, Encoding.UTF8, "application/json")
            };
            req.Headers.Add("X-Integration-Bootstrap-Key", bootstrap);
            var data = await SendAsync(req);

            var conn = await _db.HrmTenantConnections.FirstOrDefaultAsync();
            if (conn == null)
            {
                conn = new HrmTenantConnection();
                _db.HrmTenantConnections.Add(conn);
            }
            conn.ProductKey = ProductKey;
            conn.HrmApiBaseUrl = apiUrl;
            conn.HrmFrontendUrl = frontUrl;
            conn.HrmCompanyId = data.GetProperty("companyId").GetInt32();
            conn.HrmCompanyName = data.GetProperty("companyName").GetString() ?? tenant.CompanyName;
            conn.SharedSecret = data.GetProperty("sharedSecret").GetString() ?? throw new InvalidOperationException("HRM returned no shared secret.");
            conn.IsConnected = true;
            conn.ConnectedAt ??= DateTime.UtcNow;
            conn.LastSyncSummary = "Connected to an isolated Enterprise HRM company.";
            await _db.SaveChangesAsync();
            return await GetStatusAsync();
        }

        // ═════════════════════════ Workforce sync ═════════════════════════
        public async Task<HrmSyncWorkforceResultDto> SyncWorkforceAsync(HrmSyncWorkforceRequestDto dto)
        {
            var conn = await RequireConnectionAsync();
            var result = new HrmSyncWorkforceResultDto();

            var employees = await _db.EmployeeInfos.Where(e => e.IsActive).ToListAsync();
            if (employees.Count == 0 && dto.SeedDemoStaffIfEmpty)
            {
                var demo = new (string Name, string Designation, string Salary, string Email)[]
                {
                    ("Ali Raza (Demo)", "Lead Technician", "85000", "ali.raza.demo@example.com"),
                    ("Sara Khan (Demo)", "Dispatcher", "65000", "sara.khan.demo@example.com"),
                    ("Bilal Ahmed (Demo)", "Field Technician", "55000", "bilal.ahmed.demo@example.com"),
                };
                var n = 901;
                foreach (var d in demo)
                {
                    _db.EmployeeInfos.Add(new EmployeeInfo
                    {
                        EmploymentType = "Permanent Employee", CreatedByUserId = "HRM-Connector", IsActive = true,
                        EmployeeNumber = $"DEMO {n++}", EmployeeName = d.Name, Designation = d.Designation, GrossSalary = d.Salary, EmailAddress = d.Email
                    });
                }
                await _db.SaveChangesAsync();
                employees = await _db.EmployeeInfos.Where(e => e.IsActive).ToListAsync();
                result.DemoStaffSeeded = demo.Length;
            }

            var offices = await _db.Offices.AsNoTracking().ToListAsync();
            var payload = new
            {
                offices = offices.Select(o => new { externalKey = $"office:{o.Id}", name = o.Name }),
                employees = employees.Select(e => new
                {
                    externalKey = ExternalKey(e.Id),
                    employeeCode = e.EmployeeNumber,
                    fullName = e.EmployeeName ?? $"Employee {e.Id}",
                    email = e.EmailAddress,
                    phone = e.MobileNumber,
                    cnic = e.EmployeeCnicNumber,
                    designation = e.Designation,
                    office = (string?)null,
                    basicSalary = ParseMoney(e.GrossSalary),
                    isActive = e.IsActive,
                    bankName = (string?)null,
                    bankAccountNumber = e.AccountBranchCode
                })
            };
            result.OfficesSent = offices.Count;
            result.EmployeesSent = employees.Count;

            var data = await SignedAsync(conn, HttpMethod.Post, "/api/integrations/workforce/sync", JsonSerializer.Serialize(payload, Json));
            result.HrmDepartmentsCreated = data.GetProperty("departmentsCreated").GetInt32();
            result.HrmEmployeesCreated = data.GetProperty("employeesCreated").GetInt32();
            result.HrmEmployeesUpdated = data.GetProperty("employeesUpdated").GetInt32();
            result.HrmTotalEmployees = data.GetProperty("totalEmployees").GetInt32();

            // Employees that exist only in HRM (created there) are mirrored into the ERP roster.
            var known = employees.Select(e => ExternalKey(e.Id)).ToHashSet();
            var allEmails = employees.Select(e => (e.EmailAddress ?? "").ToLowerInvariant()).Where(s => s.Length > 0).ToHashSet();
            foreach (var h in data.GetProperty("employees").EnumerateArray())
            {
                var key = h.TryGetProperty("externalKey", out var k) && k.ValueKind == JsonValueKind.String ? k.GetString() : null;
                if (key != null && known.Contains(key)) continue;
                var email = h.TryGetProperty("email", out var em) && em.ValueKind == JsonValueKind.String ? em.GetString() : null;
                if (!string.IsNullOrWhiteSpace(email) && allEmails.Contains(email.ToLowerInvariant())) continue;
                var code = h.GetProperty("employeeCode").GetString();
                if (await _db.EmployeeInfos.AnyAsync(e => e.EmployeeNumber == code)) continue;
                _db.EmployeeInfos.Add(new EmployeeInfo
                {
                    EmploymentType = "Permanent Employee", CreatedByUserId = "HRM-Connector", IsActive = h.GetProperty("isActive").GetBoolean(),
                    EmployeeNumber = code, EmployeeName = h.GetProperty("fullName").GetString(), EmailAddress = email,
                    Designation = h.TryGetProperty("designation", out var ds) && ds.ValueKind == JsonValueKind.String ? ds.GetString() : null,
                    GrossSalary = h.GetProperty("basicSalary").GetDecimal().ToString("0.##")
                });
                result.ErpEmployeesCreatedFromHrm++;
            }
            conn.LastSyncedAt = DateTime.UtcNow;
            conn.LastSyncSummary = $"Workforce synced: {employees.Count} ERP employee(s) ↔ {result.HrmTotalEmployees} in HRM.";
            await _db.SaveChangesAsync();
            return result;
        }

        // ═════════════════════════ Field inputs ═════════════════════════
        public async Task<int> PushFieldInputsAsync(int year, int month)
        {
            var conn = await RequireConnectionAsync();
            var from = new DateTime(year, month, 1);
            var to = from.AddMonths(1);
            var logs = await _db.TimeLogs.AsNoTracking()
                .Where(t => t.CheckOutTime != null && t.CheckInTime >= from && t.CheckInTime < to).ToListAsync();
            if (logs.Count == 0) return 0;

            var techIds = logs.Select(l => l.TechnicianId).Distinct().ToList();
            var users = await _db.Users.AsNoTracking().Where(u => techIds.Contains(u.Id) && u.TenantId == TenantId).ToListAsync();
            var emails = users.Where(u => !string.IsNullOrEmpty(u.Email)).ToDictionary(u => u.Id, u => u.Email!.ToLowerInvariant());
            var infos = await _db.EmployeeInfos.AsNoTracking().Where(e => e.IsActive && e.EmailAddress != null).ToListAsync();

            var items = new List<object>();
            foreach (var g in logs.GroupBy(l => l.TechnicianId))
            {
                if (!emails.TryGetValue(g.Key, out var email)) continue;
                var info = infos.FirstOrDefault(i => string.Equals(i.EmailAddress, email, StringComparison.OrdinalIgnoreCase));
                if (info == null) continue;
                var hours = g.Sum(l => l.GetTotalHours());
                var otHours = Math.Max(0d, hours - 176d); // 22 working days x 8h standard month
                var rate = g.Average(l => l.HourlyRate);
                var amount = Math.Round((decimal)otHours * rate * 1.5m, 2);
                items.Add(new { externalKey = ExternalKey(info.Id), overtimeHours = Math.Round((decimal)otHours, 2), fieldAllowanceAmount = amount });
            }
            if (items.Count == 0) return 0;
            var data = await SignedAsync(conn, HttpMethod.Post, "/api/integrations/field-inputs/push",
                JsonSerializer.Serialize(new { year, month, items }, Json));
            return data.GetProperty("applied").GetInt32();
        }

        // ═════════════════════════ Pull finances ═════════════════════════
        public async Task<HrmPullResultDto> PullFinancesAsync()
        {
            var conn = await RequireConnectionAsync();
            var data = await SignedAsync(conn, HttpMethod.Get, "/api/integrations/finances/events", string.Empty);
            var result = new HrmPullResultDto();
            foreach (var el in data.EnumerateArray())
            {
                result.EventsReceived++;
                var raw = el.GetRawText();
                try
                {
                    var evt = JsonSerializer.Deserialize<HrmInboundEventDto>(raw, Json)!;
                    var r = await IngestEventAsync(evt, raw);
                    if (r.AlreadyPosted) result.AlreadyPosted++; else result.VouchersPosted++;
                }
                catch (Exception ex)
                {
                    result.Failed++;
                    result.Errors.Add(ex.Message);
                    _db.ChangeTracker.Clear();
                }
            }
            await TouchConnectionAsync($"Finance pull: {result.VouchersPosted} posted, {result.AlreadyPosted} already posted, {result.Failed} failed.");
            return result;
        }

        // ═════════════════════════ SSO ═════════════════════════
        public async Task<HrmSsoLaunchResultDto> CreateSsoLaunchAsync()
        {
            var conn = await RequireConnectionAsync();
            var email = _currentUser.Email ?? throw new UnauthorizedAccessException("Email missing from session.");
            var user = await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Email == email && u.TenantId == TenantId);
            var body = JsonSerializer.Serialize(new { email, fullName = user?.FullName ?? email, erpRole = _currentUser.Role }, Json);
            var data = await SignedAsync(conn, HttpMethod.Post, "/api/integrations/sso/exchange", body);
            var ticket = data.GetProperty("ticket").GetString();
            return new HrmSsoLaunchResultDto
            {
                Url = $"{conn.HrmFrontendUrl.TrimEnd('/')}/sso-callback?ticket={Uri.EscapeDataString(ticket!)}",
                ExpiresAt = DateTime.UtcNow.AddSeconds(60)
            };
        }

        // ═════════════════════════ Disbursement ═════════════════════════
        public async Task<HrmVoucherDto> DisburseVoucherAsync(int voucherId, HrmDisburseVoucherDto dto)
        {
            var voucher = await _db.HrmFinancialVouchers.Include(v => v.Lines).FirstOrDefaultAsync(v => v.Id == voucherId)
                ?? throw new KeyNotFoundException("Voucher not found.");
            if (voucher.LinkedAmountRequestFormId == null)
                throw new InvalidOperationException("This voucher has nothing to disburse.");
            var arf = await _db.AmountRequestForms.Include(a => a.Payments).FirstAsync(a => a.Id == voucher.LinkedAmountRequestFormId);

            var already = arf.Payments.Sum(p => p.ReleasedAmount);
            var remaining = Math.Round(arf.AdvanceRequested - already, 2);
            if (remaining <= 0) throw new InvalidOperationException("This voucher is already fully disbursed.");

            Cheque? cheque = null;
            if (dto.ChequeId.HasValue)
            {
                cheque = await _db.Cheques.Include(c => c.Payments).FirstOrDefaultAsync(c => c.Id == dto.ChequeId.Value);
                if (cheque == null || cheque.IsDeleted || !cheque.IsActive) throw new InvalidOperationException("Invalid or inactive cheque selected.");
                var left = cheque.InitialAmount - cheque.Payments.Sum(p => p.ReleasedAmount);
                if (remaining > left) throw new InvalidOperationException($"Cheque limit exceeded. Remaining balance is {left:N2}.");
            }

            var mode = cheque != null ? "Cheque" : "Transfer";
            var reference = cheque != null ? $"Cheque #{cheque.ChequeNumber} ({cheque.BankName})" : (string.IsNullOrWhiteSpace(dto.BankReference) ? "Bank transfer" : $"Bank transfer {dto.BankReference!.Trim()}");
            _db.AmountRequestPayments.Add(new AmountRequestPayment
            {
                AmountRequestFormId = arf.Id,
                ReleasedDate = DateTime.UtcNow,
                ReleasedAmount = remaining,
                ReceivedBy = arf.EmployeeName,
                ModeOfPayment = mode,
                Remarks = $"HRM {voucher.VoucherNumber} – {reference}" + (string.IsNullOrWhiteSpace(dto.Remarks) ? "" : $" – {dto.Remarks}"),
                ChequeId = cheque?.Id
            });
            arf.AccountsDateOfEntry ??= DateTime.UtcNow;
            arf.AccountsDateOfFundReleased = DateTime.UtcNow;
            arf.AccountsReleasedAmount = (arf.AccountsReleasedAmount ?? 0m) + remaining;
            arf.AccountsRemarks = reference;
            arf.Status = "Released";
            arf.UpdatedAt = DateTime.UtcNow;
            await _db.SaveChangesAsync();

            await OnArfPaymentAsync(arf.Id);
            var fresh = await _db.HrmFinancialVouchers.AsNoTracking().Include(v => v.Lines).FirstAsync(v => v.Id == voucherId);
            return MapVoucher(fresh);
        }

        public async Task OnArfPaymentAsync(int amountRequestFormId)
        {
            try
            {
                var voucher = await _db.HrmFinancialVouchers.FirstOrDefaultAsync(v => v.LinkedAmountRequestFormId == amountRequestFormId);
                if (voucher == null) return;

                var payments = await _db.AmountRequestPayments.AsNoTracking()
                    .Include(p => p.Cheque)
                    .Where(p => p.AmountRequestFormId == amountRequestFormId).OrderBy(p => p.Id).ToListAsync();
                var paid = Math.Round(payments.Sum(p => p.ReleasedAmount), 2);
                voucher.DisbursedAmount = paid;
                voucher.PaymentStatus = paid + 0.005m >= voucher.NetPayableAmount ? "DisbursedAndReconciled" : paid > 0 ? "PartiallyReleased" : "PostedPendingDisbursement";
                if (paid > 0)
                {
                    voucher.DisbursedAt = payments.Max(p => p.ReleasedDate) ?? DateTime.UtcNow;
                    var last = payments.Last();
                    voucher.PaymentReference = last.Cheque != null
                        ? $"Cheque #{last.Cheque.ChequeNumber} ({last.Cheque.BankName})"
                        : TrimTo(string.IsNullOrWhiteSpace(last.Remarks) ? last.ModeOfPayment : last.Remarks, 300);
                }

                if (voucher.PaymentStatus == "DisbursedAndReconciled" && voucher.EventType == "PAYROLL_RUN_FINALIZED" && voucher.PeriodYear.HasValue && voucher.PeriodMonth.HasValue)
                {
                    var start = new DateTime(voucher.PeriodYear.Value, voucher.PeriodMonth.Value, 1);
                    var slips = await _db.Payslips.Where(p => p.PeriodStart == start && p.Status == PayslipStatus.Approved).ToListAsync();
                    foreach (var s in slips) s.Status = PayslipStatus.Paid;
                }
                await _db.SaveChangesAsync();

                var conn = await _db.HrmTenantConnections.AsNoTracking().FirstOrDefaultAsync();
                if (conn is { IsConnected: true })
                {
                    var arfNumber = voucher.LinkedArfNumber;
                    var body = JsonSerializer.Serialize(new
                    {
                        idempotencyKey = voucher.IdempotencyKey,
                        externalVoucherNumber = voucher.VoucherNumber,
                        externalDisbursementRef = arfNumber,
                        paymentStatus = voucher.PaymentStatus,
                        chequeOrBankRef = voucher.PaymentReference,
                        disbursedAt = voucher.DisbursedAt
                    }, Json);
                    await SignedAsync(conn, HttpMethod.Post, "/api/integrations/disbursement-status", body);
                }
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "HRM disbursement reconciliation failed for ARF {ArfId}; will self-heal on next pull.", amountRequestFormId);
            }
        }

        // ═════════════════════════ Complete workflow ═════════════════════════
        public async Task<HrmWorkflowResultDto> RunCompleteWorkflowAsync(HrmRunWorkflowRequestDto dto)
        {
            var prev = DateTime.UtcNow.AddMonths(-1);
            var year = dto.Year ?? prev.Year;
            var month = dto.Month ?? prev.Month;
            var result = new HrmWorkflowResultDto { Year = year, Month = month };
            var sw = Stopwatch.StartNew();

            async Task<bool> Stage(int n, string title, Func<Task<string>> work)
            {
                var st = new HrmWorkflowStageDto { Stage = n, Title = title };
                var t0 = sw.ElapsedMilliseconds;
                try { st.Detail = await work(); st.Status = st.Detail.StartsWith("(skipped)") ? "skipped" : "done"; }
                catch (Exception ex)
                {
                    st.Status = "failed"; st.Detail = ex.Message; result.Error = ex.Message;
                    _db.ChangeTracker.Clear();
                }
                st.ElapsedMs = sw.ElapsedMilliseconds - t0;
                result.Stages.Add(st);
                return st.Status != "failed";
            }

            if (!await Stage(1, "Isolated company link", async () =>
                {
                    var s = await GetStatusAsync();
                    if (!s.IsConnected) s = await ConnectAsync();
                    return $"ERP company '{s.TenantName}' ↔ isolated HRM company #{s.HrmCompanyId} ('{s.HrmCompanyName}').";
                })) return result;

            if (!await Stage(2, "Workforce & cost-center sync", async () =>
                {
                    var r = await SyncWorkforceAsync(new HrmSyncWorkforceRequestDto { SeedDemoStaffIfEmpty = dto.SeedDemoStaffIfEmpty });
                    return $"Sent {r.EmployeesSent} employee(s) and {r.OfficesSent} office(s); HRM now has {r.HrmTotalEmployees} employee(s)" + (r.DemoStaffSeeded > 0 ? $" ({r.DemoStaffSeeded} demo staff seeded)." : ".");
                })) return result;

            if (!await Stage(3, "Field hours → payroll inputs", async () =>
                {
                    var n = await PushFieldInputsAsync(year, month);
                    return n > 0 ? $"Pushed field overtime/bonus for {n} technician(s)." : "(skipped) No completed field time logs for that month.";
                })) return result;

            if (!await Stage(4, "HRM statutory payroll, advances & loans", async () =>
                {
                    var conn = await RequireConnectionAsync();
                    var data = await SignedAsync(conn, HttpMethod.Post, "/api/integrations/workflow/execute-showcase",
                        JsonSerializer.Serialize(new { year, month, createSalaryAdvance = dto.CreateSalaryAdvance }, Json));
                    var steps = data.GetProperty("steps").EnumerateArray().Select(x => x.GetString()).ToList();
                    return string.Join(" ", steps);
                })) return result;

            if (!await Stage(5, "Balanced vouchers & Accounts payout queue", async () =>
                {
                    var pull = await PullFinancesAsync();
                    var total = await _db.HrmFinancialVouchers.CountAsync();
                    return $"{total} balanced double-entry voucher(s) in ERP finance ({pull.VouchersPosted} newly posted, {pull.AlreadyPosted} already pushed live by HRM). Payouts are waiting in the Accounts ARF queue.";
                })) return result;

            if (!await Stage(6, "Bank / cheque release & HRM reconciliation", async () =>
                {
                    if (!dto.AutoDisburseInAccounts) return "(skipped) Left in the Accounts queue — release it live with one click below.";
                    var pending = await _db.HrmFinancialVouchers.AsNoTracking()
                        .Where(v => v.LinkedAmountRequestFormId != null && v.PaymentStatus != "DisbursedAndReconciled").ToListAsync();
                    foreach (var v in pending)
                        await DisburseVoucherAsync(v.Id, new HrmDisburseVoucherDto { ModeOfPayment = "Transfer", BankReference = $"AUTO-{v.VoucherNumber}", Remarks = "Auto-released by enterprise workflow" });
                    return $"Released {pending.Count} payout(s) and confirmed each one back to HRM.";
                })) return result;

            result.Success = true;
            var vs = await _db.HrmFinancialVouchers.AsNoTracking().Include(v => v.Lines).OrderByDescending(v => v.Id).Take(10).ToListAsync();
            result.Vouchers = vs.Select(MapVoucher).ToList();
            return result;
        }

        // ═════════════════════════ Inbound webhook ═════════════════════════
        public async Task<HrmTenantConnection> VerifyInboundAsync(string? product, string? externalTenantId, string? hrmCompanyId, string? timestamp, string? signature, string body)
        {
            if (string.IsNullOrWhiteSpace(product) || string.IsNullOrWhiteSpace(signature) || string.IsNullOrWhiteSpace(timestamp)
                || !int.TryParse(externalTenantId, out var tenantId) || !int.TryParse(hrmCompanyId, out var companyId))
                throw new UnauthorizedAccessException("Missing integration headers.");
            if (!long.TryParse(timestamp, out var ts) || Math.Abs(DateTimeOffset.UtcNow.ToUnixTimeSeconds() - ts) > 300)
                throw new UnauthorizedAccessException("Integration request expired.");

            var conn = await _db.HrmTenantConnections.IgnoreQueryFilters().AsNoTracking()
                .FirstOrDefaultAsync(c => c.TenantId == tenantId && c.HrmCompanyId == companyId && !c.IsDeleted && c.IsConnected);
            if (conn == null || !string.Equals(conn.ProductKey, ProductKey, StringComparison.OrdinalIgnoreCase)
                || !string.Equals(product.Trim(), ProductKey, StringComparison.OrdinalIgnoreCase))
                throw new UnauthorizedAccessException("Unknown integration.");

            var expected = Sign(conn.SharedSecret, timestamp, body);
            var a = Encoding.UTF8.GetBytes(expected);
            var b = Encoding.UTF8.GetBytes(signature.Trim().ToLowerInvariant());
            if (a.Length != b.Length || !CryptographicOperations.FixedTimeEquals(a, b))
                throw new UnauthorizedAccessException("Invalid integration signature.");
            return conn;
        }

        // ═════════════════════════ Ingest (double-entry posting) ═════════════════════════
        public async Task<HrmIngestResultDto> IngestEventAsync(HrmInboundEventDto evt, string rawPayloadJson)
        {
            var tid = TenantId;
            if (string.IsNullOrWhiteSpace(evt.IdempotencyKey)) throw new InvalidOperationException("Event has no idempotency key.");

            var existing = await _db.HrmFinancialVouchers.AsNoTracking().FirstOrDefaultAsync(v => v.IdempotencyKey == evt.IdempotencyKey);
            if (existing != null) return ToResult(existing, true);

            var conn = await _db.HrmTenantConnections.AsNoTracking().FirstOrDefaultAsync();
            var lines = BuildLines(evt);
            var totalDebit = Math.Round(lines.Sum(l => l.Debit), 2);
            var totalCredit = Math.Round(lines.Sum(l => l.Credit), 2);
            if (totalDebit != totalCredit || totalDebit <= 0)
                throw new InvalidOperationException($"Voucher for {evt.ReferenceCode} is not balanced (Dr {totalDebit:N2} ≠ Cr {totalCredit:N2}).");

            var period = DateTime.UtcNow.ToString("yyyyMM");
            var seq = await _docNumbers.NextAsync(tid, "HRM_JV", period, async () => await _db.HrmFinancialVouchers.IgnoreQueryFilters().CountAsync(v => v.TenantId == tid));
            var voucher = new HrmFinancialVoucher
            {
                VoucherNumber = $"JV-HRM-{period}-{seq:D3}",
                IdempotencyKey = evt.IdempotencyKey, EventType = evt.EventType, HrmCompanyId = evt.HrmCompanyId, HrmSourceEntityId = evt.HrmSourceEntityId,
                HrmReferenceCode = evt.ReferenceCode, PeriodYear = evt.PeriodYear, PeriodMonth = evt.PeriodMonth,
                Currency = string.IsNullOrWhiteSpace(evt.Currency) ? "PKR" : evt.Currency,
                SummaryDescription = TrimTo(evt.Summary, 500), GrossAmount = Math.Round(evt.GrossAmount, 2), NetPayableAmount = Math.Round(evt.NetPayableAmount, 2),
                StatutoryLiabilitiesAmount = Math.Round(evt.StatutoryLiabilitiesAmount, 2), RecoveriesAmount = Math.Round(evt.RecoveriesAmount, 2),
                TotalDebit = totalDebit, TotalCredit = totalCredit, RawPayloadJson = rawPayloadJson,
                PaymentStatus = evt.NetPayableAmount > 0 ? "PostedPendingDisbursement" : "SettledZeroNet",
                Lines = lines
            };

            if (evt.NetPayableAmount > 0 && (conn?.AutoCreateDisbursementArf ?? true))
            {
                var arfPrefix = (await _branding.GetForTenantAsync(tid)).ArfPrefix;
                arfPrefix = string.IsNullOrWhiteSpace(arfPrefix) ? "ARF" : arfPrefix.Trim();
                var arfSeq = await _docNumbers.NextAsync(tid, "ARF", "", async () => (long)(await _db.AmountRequestForms.MaxAsync(a => (int?)a.Id) ?? 0));
                var isPayroll = evt.EventType == "PAYROLL_RUN_FINALIZED";
                var emp = evt.Employee;
                var arf = new AmountRequestForm
                {
                    ArfNumber = $"{arfPrefix}{arfSeq:D5}",
                    EmployeeName = isPayroll ? $"HRM Payroll Batch ({evt.PeriodYear}-{evt.PeriodMonth:00})" : (emp?.Name ?? "HRM Employee"),
                    EmployeeEmail = isPayroll ? string.Empty : (emp?.Email ?? string.Empty),
                    AdvanceRequested = Math.Round(evt.NetPayableAmount, 2),
                    AccountDetail = isPayroll ? "Bank transfer batch – net salaries" : (string.IsNullOrWhiteSpace(emp?.BankDetails) ? "Pay to employee account on file" : emp!.BankDetails!),
                    DateOfFundRequired = DateTime.UtcNow.Date,
                    ClientName = "Internal – Enterprise HRM",
                    CustomSiteName = "Head Office",
                    PurposeOfAdvance = PurposeFor(evt),
                    Status = "PendingAccounts",
                    DirectorName = "HRM Statutory Engine", DirectorApprovalDate = DateTime.UtcNow, DirectorComment = $"Auto-verified by Enterprise HRM ({evt.ReferenceCode}).",
                    CeoName = "Auto-Verified Policy", CeoApprovalDate = DateTime.UtcNow, CeoComment = "Statutory payroll / employee finance event — Accounts to release."
                };
                _db.AmountRequestForms.Add(arf);
                voucher.LinkedAmountRequestForm = arf;
                voucher.LinkedArfNumber = arf.ArfNumber;

                if (isPayroll && (conn?.AutoSyncExpensesAndPayslips ?? true))
                {
                    var expense = new Expense
                    {
                        AmountRequestForm = arf, CreatedByEmail = "hrm-integration", Status = "Accepted", ReviewedByEmail = "hrm-integration",
                        ReviewerComments = $"Auto-posted from {voucher.VoucherNumber}", ReviewedAt = DateTime.UtcNow
                    };
                    var periodEnd = evt.PeriodYear.HasValue && evt.PeriodMonth.HasValue
                        ? new DateTime(evt.PeriodYear.Value, evt.PeriodMonth.Value, DateTime.DaysInMonth(evt.PeriodYear.Value, evt.PeriodMonth.Value))
                        : DateTime.UtcNow.Date;
                    var deptNet = evt.Departments.Count > 0 ? evt.Departments : new List<HrmDepartmentTotalDto> { new() { Name = "Payroll", EmployeeCount = evt.EmployeeCount, Net = evt.NetPayableAmount } };
                    foreach (var d in deptNet.Where(d => d.Net > 0))
                        expense.Items.Add(new ExpenseItem
                        {
                            ExpenseDate = periodEnd, EmployeeName = $"{d.Name} ({d.EmployeeCount} employees)", EmployeeDesignation = "Payroll",
                            ExpenseType = "Payroll", DescriptionItems = $"Net salaries {evt.ReferenceCode}", Amount = Math.Round(d.Net, 2), Remarks = voucher.VoucherNumber
                        });
                    _db.Expenses.Add(expense);
                    voucher.LinkedExpense = expense;
                    await UpsertPayslipsAsync(evt, tid);
                }
            }
            else if (evt.EventType == "PAYROLL_RUN_FINALIZED" && (conn?.AutoSyncExpensesAndPayslips ?? true))
            {
                await UpsertPayslipsAsync(evt, tid);
            }

            _db.HrmFinancialVouchers.Add(voucher);
            try
            {
                await _db.SaveChangesAsync();
            }
            catch (DbUpdateException)
            {
                // Lost a race with a concurrent push of the same event: the unique key makes the winner authoritative.
                _db.ChangeTracker.Clear();
                var winner = await _db.HrmFinancialVouchers.AsNoTracking().FirstOrDefaultAsync(v => v.IdempotencyKey == evt.IdempotencyKey);
                if (winner != null) return ToResult(winner, true);
                throw;
            }

            if (conn != null) await TouchConnectionAsync($"Posted {voucher.VoucherNumber} ({evt.ReferenceCode}).");
            return ToResult(voucher, false);
        }

        // ───────────────────────── voucher line builders ─────────────────────────
        private static List<HrmFinancialVoucherLine> BuildLines(HrmInboundEventDto e)
        {
            var lines = new List<HrmFinancialVoucherLine>();
            HrmFinancialVoucherLine L(string code, string name, string cat, decimal dr, decimal cr, string? dept = null, string? emp = null, string? narr = null) =>
                new() { AccountCode = code, AccountName = name, AccountCategory = cat, Debit = Math.Round(dr, 2), Credit = Math.Round(cr, 2), CostCenterOrDepartment = dept, EmployeeName = emp, Narration = narr ?? e.ReferenceCode };
            void Add(HrmFinancialVoucherLine l) { if (l.Debit != 0 || l.Credit != 0) lines.Add(l); }

            switch (e.EventType)
            {
                case "PAYROLL_RUN_FINALIZED":
                {
                    var t = e.Totals ?? throw new InvalidOperationException("Payroll event has no totals.");
                    var gross = Math.Round(t.Gross, 2);
                    var net = Math.Round(t.Net, 2);
                    var residual = Math.Round(gross - net - t.EobiEmployee - t.Sessi - t.FundsEmployee - t.LoanDeduction - t.AdvanceDeduction, 2);

                    // Salary expense split per department (cost center); rounding drift goes to the last one.
                    var depts = e.Departments.Where(d => d.Gross != 0).ToList();
                    if (depts.Count == 0) depts.Add(new HrmDepartmentTotalDto { Name = "Payroll", Gross = gross });
                    var allocated = 0m;
                    for (var i = 0; i < depts.Count; i++)
                    {
                        var amt = i == depts.Count - 1 ? Math.Round(gross - allocated, 2) : Math.Round(depts[i].Gross, 2);
                        allocated += amt;
                        Add(L("5100", "Salaries, Wages & Overtime Expense", "Expense", amt, 0, depts[i].Name, null, $"{e.ReferenceCode} gross pay"));
                    }
                    Add(L("5120", "Employer EOBI & Provident Fund Expense", "Expense", t.EobiEmployer + t.FundsEmployer, 0));
                    if (residual < 0) Add(L("5150", "Payroll Adjustments", "Expense", -residual, 0));
                    Add(L("2100", "Net Salaries Payable", "Liability", 0, net));
                    Add(L("2110", "Statutory EOBI & SESSI Payable", "Liability", 0, t.EobiEmployee + t.EobiEmployer + t.Sessi));
                    Add(L("2120", "Provident / Gratuity Fund Payable", "Liability", 0, t.FundsEmployee + t.FundsEmployer));
                    Add(L("1210", "Employee Advances Receivable (recovered)", "Asset", 0, t.AdvanceDeduction));
                    Add(L("1220", "Employee Loans Receivable (installments recovered)", "Asset", 0, t.LoanDeduction));
                    if (residual > 0) Add(L("2130", "Tax & Other Payroll Deductions Payable", "Liability", 0, residual));
                    break;
                }
                case "ADVANCE_APPROVED":
                    Add(L("1210", "Employee Advances Receivable", "Asset", e.GrossAmount, 0, e.Employee?.Department, e.Employee?.Name));
                    Add(L("2105", "Employee Advance Payable", "Liability", 0, e.GrossAmount, e.Employee?.Department, e.Employee?.Name));
                    break;
                case "LOAN_ISSUED":
                    Add(L("1220", "Employee Loans Receivable", "Asset", e.GrossAmount, 0, e.Employee?.Department, e.Employee?.Name));
                    Add(L("2106", "Employee Loan Payable", "Liability", 0, e.GrossAmount, e.Employee?.Department, e.Employee?.Name));
                    break;
                case "SETTLEMENT_FINALIZED":
                {
                    var grat = e.Gratuity ?? 0m; var leave = e.LeaveEncashment ?? 0m; var pend = e.PendingSalary ?? 0m;
                    var earnings = Math.Round(grat + leave + pend, 2);
                    var loan = e.OutstandingLoan ?? 0m; var adv = e.AdvanceRecovery ?? 0m;
                    var net = Math.Round(e.NetPayableAmount, 2);
                    var other = Math.Round(earnings - loan - adv - net, 2);
                    if (other < 0) throw new InvalidOperationException($"Settlement {e.ReferenceCode} pays out more than the employee earned.");
                    var nm = e.Employee?.Name; var dp = e.Employee?.Department;
                    Add(L("5130", "End-of-Service Gratuity Expense", "Expense", grat, 0, dp, nm));
                    Add(L("5140", "Leave Encashment Expense", "Expense", leave, 0, dp, nm));
                    Add(L("5100", "Final Pending Salary Expense", "Expense", pend, 0, dp, nm));
                    Add(L("1220", "Employee Loans Receivable (settled)", "Asset", 0, loan, dp, nm));
                    Add(L("1210", "Employee Advances Receivable (settled)", "Asset", 0, adv, dp, nm));
                    Add(L("2130", "Other Settlement Deductions", "Liability", 0, other, dp, nm));
                    Add(L("2108", "Final Settlement Payable", "Liability", 0, net, dp, nm));
                    break;
                }
                default:
                    throw new InvalidOperationException($"Unsupported HRM event type '{e.EventType}'.");
            }
            return lines;
        }

        private async Task UpsertPayslipsAsync(HrmInboundEventDto evt, int tenantId)
        {
            if (!evt.PeriodYear.HasValue || !evt.PeriodMonth.HasValue) return;
            var start = new DateTime(evt.PeriodYear.Value, evt.PeriodMonth.Value, 1);
            var end = new DateTime(evt.PeriodYear.Value, evt.PeriodMonth.Value, DateTime.DaysInMonth(evt.PeriodYear.Value, evt.PeriodMonth.Value));

            var users = await _db.Users.AsNoTracking().Where(u => u.TenantId == tenantId && u.Email != null).ToListAsync();
            var byEmail = users.GroupBy(u => u.Email!.ToLowerInvariant()).ToDictionary(g => g.Key, g => g.First().Id);
            var infoById = await _db.EmployeeInfos.AsNoTracking().ToDictionaryAsync(i => i.Id, i => i.EmailAddress);

            foreach (var emp in evt.Employees)
            {
                string? email = emp.Email;
                if (emp.ExternalKey != null && TryParseKey(emp.ExternalKey, out var infoId) && infoById.TryGetValue(infoId, out var infoEmail) && !string.IsNullOrWhiteSpace(infoEmail))
                    email = infoEmail;
                var userId = !string.IsNullOrWhiteSpace(email) && byEmail.TryGetValue(email.ToLowerInvariant(), out var uid) ? uid : $"hrm:{emp.EmployeeCode ?? emp.Name}";

                var bonuses = Math.Round(emp.Allowances + emp.Overtime, 2);
                var penalties = Math.Round(Math.Max(0m, emp.Basic + bonuses - emp.Net), 2);
                var slip = await _db.Payslips.FirstOrDefaultAsync(p => p.UserId == userId && p.PeriodStart == start && p.PeriodEnd == end);
                if (slip == null)
                    _db.Payslips.Add(new Payslip { UserId = userId, PeriodStart = start, PeriodEnd = end, BaseSalaryAmount = emp.Basic, TotalBonuses = bonuses, TotalPenalties = penalties, NetPay = emp.Net, Status = PayslipStatus.Approved });
                else if (slip.Status != PayslipStatus.Paid)
                { slip.BaseSalaryAmount = emp.Basic; slip.TotalBonuses = bonuses; slip.TotalPenalties = penalties; slip.NetPay = emp.Net; }

                var profile = await _db.EmployeeProfiles.FirstOrDefaultAsync(p => p.UserId == userId);
                if (profile == null) _db.EmployeeProfiles.Add(new EmployeePayrollProfile { UserId = userId, MonthlyBaseSalary = emp.Basic });
                else profile.MonthlyBaseSalary = emp.Basic;
            }
        }

        // ───────────────────────── helpers ─────────────────────────
        /// <summary>
        /// Stamps the connection's last-sync info with a set-based UPDATE. HRM's live push and an ERP-initiated pull can run at the
        /// same time for the same tenant; a tracked update here would race on the row-version token and fail an otherwise good posting.
        /// </summary>
        private async Task TouchConnectionAsync(string summary)
        {
            var now = DateTime.UtcNow;
            var text = TrimTo(summary, 500);
            await _db.HrmTenantConnections.ExecuteUpdateAsync(s => s
                .SetProperty(c => c.LastSyncedAt, now)
                .SetProperty(c => c.LastSyncSummary, text));
        }

        private async Task<HrmTenantConnection> RequireConnectionAsync()
        {
            var conn = await _db.HrmTenantConnections.FirstOrDefaultAsync();
            if (conn is not { IsConnected: true })
                throw new InvalidOperationException("Not connected to Enterprise HRM yet. Click Connect first.");
            return conn;
        }

        private async Task<JsonElement> SignedAsync(HrmTenantConnection conn, HttpMethod method, string path, string body)
        {
            var ts = DateTimeOffset.UtcNow.ToUnixTimeSeconds().ToString();
            using var req = new HttpRequestMessage(method, conn.HrmApiBaseUrl.TrimEnd('/') + path);
            if (method != HttpMethod.Get) req.Content = new StringContent(body, Encoding.UTF8, "application/json");
            req.Headers.Add("X-Integration-Product", conn.ProductKey);
            req.Headers.Add("X-Integration-CompanyId", conn.HrmCompanyId.ToString());
            req.Headers.Add("X-Integration-Timestamp", ts);
            req.Headers.Add("X-Integration-Signature", Sign(conn.SharedSecret, ts, body));
            return await SendAsync(req);
        }

        /// <summary>Sends a request and unwraps the HRM ApiResponse envelope; throws with HRM's own message on failure.</summary>
        private static async Task<JsonElement> SendAsync(HttpRequestMessage req)
        {
            HttpResponseMessage resp;
            try { resp = await Http.SendAsync(req); }
            catch (Exception ex) { throw new InvalidOperationException("Enterprise HRM is not reachable: " + ex.Message, ex); }
            using (resp)
            {
                var text = await resp.Content.ReadAsStringAsync();
                JsonDocument? doc = null;
                try { doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(text) ? "{}" : text); } catch { /* non-JSON error page */ }
                if (!resp.IsSuccessStatusCode)
                {
                    var msg = doc != null && doc.RootElement.ValueKind == JsonValueKind.Object && doc.RootElement.TryGetProperty("message", out var m) ? m.GetString() : null;
                    throw new InvalidOperationException($"Enterprise HRM rejected the request ({(int)resp.StatusCode}): {msg ?? TrimTo(text, 200)}");
                }
                var root = doc!.RootElement;
                return root.ValueKind == JsonValueKind.Object && root.TryGetProperty("data", out var data) ? data.Clone() : root.Clone();
            }
        }

        private static string Sign(string secret, string timestamp, string body)
        {
            using var h = new HMACSHA256(Encoding.UTF8.GetBytes(secret));
            return Convert.ToHexString(h.ComputeHash(Encoding.UTF8.GetBytes($"{timestamp}.{body}"))).ToLowerInvariant();
        }

        private string ExternalKey(int employeeInfoId) => $"{ProductKey}:emp:{employeeInfoId}";
        private static bool TryParseKey(string key, out int id)
        {
            id = 0;
            var i = key.LastIndexOf(':');
            return i >= 0 && int.TryParse(key[(i + 1)..], out id);
        }

        private static decimal ParseMoney(string? s) =>
            decimal.TryParse((s ?? "").Replace(",", "").Trim(), System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out var d) ? d : 0m;

        private static string PurposeFor(HrmInboundEventDto e) => e.EventType switch
        {
            "PAYROLL_RUN_FINALIZED" => $"[HRM Payroll {e.ReferenceCode}] Net salary disbursement for {e.EmployeeCount} employees",
            "ADVANCE_APPROVED" => $"[HRM Advance {e.ReferenceCode}] {(string.IsNullOrWhiteSpace(e.Notes) ? "Salary advance" : e.Notes)}",
            "LOAN_ISSUED" => $"[HRM Loan {e.ReferenceCode}] {e.TotalInstallments}-month employee loan",
            "SETTLEMENT_FINALIZED" => $"[HRM Settlement {e.ReferenceCode}] Final employee settlement payout",
            _ => $"[HRM {e.ReferenceCode}]"
        };

        private static string FirstNonEmpty(params string?[] candidates) =>
            candidates.FirstOrDefault(s => !string.IsNullOrWhiteSpace(s))?.Trim() ?? string.Empty;

        private string? DetectCurrentApiOrigin()
        {
            var req = _httpContextAccessor.HttpContext?.Request;
            if (req == null || !req.Host.HasValue) return null;
            var proto = req.Headers["X-Forwarded-Proto"].FirstOrDefault();
            var host = req.Headers["X-Forwarded-Host"].FirstOrDefault();
            var scheme = string.IsNullOrWhiteSpace(proto) ? req.Scheme : proto.Split(',')[0].Trim();
            var authority = string.IsNullOrWhiteSpace(host) ? req.Host.Value : host.Split(',')[0].Trim();
            return $"{scheme}://{authority}";
        }

        private string? DetectCurrentFrontendOrigin()
        {
            var req = _httpContextAccessor.HttpContext?.Request;
            if (req == null) return null;
            var origin = req.Headers["Origin"].FirstOrDefault();
            if (!string.IsNullOrWhiteSpace(origin)) return origin.Trim();
            var referer = req.Headers["Referer"].FirstOrDefault();
            if (Uri.TryCreate(referer, UriKind.Absolute, out var uri)) return $"{uri.Scheme}://{uri.Authority}";
            return null;
        }

        private static string TrimTo(string? s, int max) => string.IsNullOrEmpty(s) ? string.Empty : (s!.Length <= max ? s : s[..max]);

        private static HrmIngestResultDto ToResult(HrmFinancialVoucher v, bool already) => new()
        {
            VoucherNumber = v.VoucherNumber, ArfNumber = v.LinkedArfNumber, PaymentStatus = v.PaymentStatus,
            PaymentReference = v.PaymentReference, AlreadyPosted = already
        };

        private static HrmVoucherDto MapVoucher(HrmFinancialVoucher v) => new()
        {
            Id = v.Id, VoucherNumber = v.VoucherNumber, EventType = v.EventType, HrmReferenceCode = v.HrmReferenceCode,
            PeriodYear = v.PeriodYear, PeriodMonth = v.PeriodMonth, Currency = v.Currency, SummaryDescription = v.SummaryDescription,
            GrossAmount = v.GrossAmount, NetPayableAmount = v.NetPayableAmount, StatutoryLiabilitiesAmount = v.StatutoryLiabilitiesAmount,
            RecoveriesAmount = v.RecoveriesAmount, TotalDebit = v.TotalDebit, TotalCredit = v.TotalCredit, IsBalanced = v.TotalDebit == v.TotalCredit,
            LinkedAmountRequestFormId = v.LinkedAmountRequestFormId, LinkedArfNumber = v.LinkedArfNumber, PaymentStatus = v.PaymentStatus,
            DisbursedAmount = v.DisbursedAmount, DisbursedAt = v.DisbursedAt, PaymentReference = v.PaymentReference, CreatedAt = v.CreatedAt,
            Lines = v.Lines.OrderBy(l => l.Id).Select(l => new HrmVoucherLineDto
            {
                AccountCode = l.AccountCode, AccountName = l.AccountName, AccountCategory = l.AccountCategory,
                CostCenterOrDepartment = l.CostCenterOrDepartment, EmployeeName = l.EmployeeName, Debit = l.Debit, Credit = l.Credit, Narration = l.Narration
            }).ToList()
        };
    }
}
