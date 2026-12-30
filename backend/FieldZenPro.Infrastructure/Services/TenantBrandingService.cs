using System;
using System.Text.Json;
using System.Threading.Tasks;
using FieldZenPro.Application.Common;
using FieldZenPro.Application.DTOs.Company;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Entities.System;
using FieldZenPro.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;

namespace FieldZenPro.Infrastructure.Services
{
    public class TenantBrandingService : ITenantBrandingService
    {
        private static readonly TimeSpan CacheTtl = TimeSpan.FromSeconds(60);
        private static readonly JsonSerializerOptions JsonOpts = new() { PropertyNameCaseInsensitive = true };

        private readonly ApplicationDbContext _db;
        private readonly ICurrentUserService _currentUser;
        private readonly IMemoryCache _cache;

        public TenantBrandingService(ApplicationDbContext db, ICurrentUserService currentUser, IMemoryCache cache)
        {
            _db = db;
            _currentUser = currentUser;
            _cache = cache;
        }

        private static string CacheKey(int tenantId) => $"fzp:branding:{tenantId}";

        public void InvalidateCache(int tenantId) => _cache.Remove(CacheKey(tenantId));

        public async Task<TenantSettingsDto> GetCurrentAsync()
        {
            var tenantId = _currentUser.TenantId ?? 0;
            if (tenantId <= 0)
            {
                return new TenantSettingsDto
                {
                    LegalName = "FieldZenPro",
                    DisplayName = "FieldZenPro"
                };
            }
            return await GetForTenantAsync(tenantId);
        }

        public async Task<TenantSettingsDto> GetForTenantAsync(int tenantId)
        {
            if (tenantId <= 0)
            {
                return new TenantSettingsDto { LegalName = "FieldZenPro", DisplayName = "FieldZenPro" };
            }

            if (_cache.TryGetValue(CacheKey(tenantId), out TenantSettingsDto? cached) && cached != null)
            {
                return cached;
            }

            var entity = await _db.TenantSettings
                .IgnoreQueryFilters()
                .AsNoTracking()
                .FirstOrDefaultAsync(s => s.TenantId == tenantId);

            if (entity == null)
            {
                var tInfo = await _db.Tenants
                    .AsNoTracking()
                    .Where(t => t.Id == tenantId)
                    .Select(t => new { t.CompanyName, t.CountryCode })
                    .FirstOrDefaultAsync();

                entity = BuildDefaultEntity(tenantId, tInfo?.CompanyName ?? "Company", tInfo?.CountryCode);
                try
                {
                    _db.TenantSettings.Add(entity);
                    await _db.SaveChangesAsync();
                }
                catch (DbUpdateException)
                {
                    _db.Entry(entity).State = EntityState.Detached;
                    entity = await _db.TenantSettings
                        .IgnoreQueryFilters()
                        .AsNoTracking()
                        .FirstOrDefaultAsync(s => s.TenantId == tenantId) ?? entity;
                }
            }

            var dto = MapToDto(entity);
            _cache.Set(CacheKey(tenantId), dto, CacheTtl);
            return dto;
        }

        public async Task EnsureDefaultSettingsAsync(int tenantId, string companyName, string? countryCode = null)
        {
            if (tenantId <= 0) return;
            var exists = await _db.TenantSettings.IgnoreQueryFilters().AnyAsync(s => s.TenantId == tenantId);
            if (exists) return;

            _db.TenantSettings.Add(BuildDefaultEntity(tenantId, companyName, countryCode));
            await _db.SaveChangesAsync();
            InvalidateCache(tenantId);
        }

        public async Task<TenantSettingsDto> UpdateCurrentAsync(TenantSettingsDto dto)
        {
            var tenantId = _currentUser.TenantId ?? throw new UnauthorizedAccessException("Tenant context required.");
            var entity = await _db.TenantSettings.FirstOrDefaultAsync(s => s.TenantId == tenantId);
            if (entity == null)
            {
                entity = BuildDefaultEntity(tenantId, dto.DisplayName);
                _db.TenantSettings.Add(entity);
            }

            entity.LegalName = (dto.LegalName ?? string.Empty).Trim();
            entity.DisplayName = string.IsNullOrWhiteSpace(dto.DisplayName) ? entity.LegalName : dto.DisplayName.Trim();
            entity.Tagline = (dto.Tagline ?? string.Empty).Trim();
            entity.NtnNumber = (dto.NtnNumber ?? string.Empty).Trim();
            entity.StrnNumber = (dto.StrnNumber ?? string.Empty).Trim();
            entity.Phone = (dto.Phone ?? string.Empty).Trim();
            entity.SecondaryPhone = (dto.SecondaryPhone ?? string.Empty).Trim();
            entity.SupportEmail = (dto.SupportEmail ?? string.Empty).Trim();
            entity.Website = (dto.Website ?? string.Empty).Trim();
            entity.HeadOfficeAddress = (dto.HeadOfficeAddress ?? string.Empty).Trim();
            entity.RegionalOfficesJson = string.IsNullOrWhiteSpace(dto.RegionalOfficesJson) ? "[]" : dto.RegionalOfficesJson;

            entity.LogoUrl = dto.LogoUrl;
            entity.HeaderImageUrl = dto.HeaderImageUrl;
            entity.FooterImageUrl = dto.FooterImageUrl;
            entity.StampUrl = dto.StampUrl;
            entity.UseLegacyStaticLetterhead = dto.UseLegacyStaticLetterhead;

            entity.SignatoryName = (dto.SignatoryName ?? string.Empty).Trim();
            entity.SignatoryTitle = (dto.SignatoryTitle ?? string.Empty).Trim();
            entity.SignatoryPhone = (dto.SignatoryPhone ?? string.Empty).Trim();
            entity.SignatoryEmail = (dto.SignatoryEmail ?? string.Empty).Trim();

            entity.EstimationSignatoryName = (dto.EstimationSignatoryName ?? string.Empty).Trim();
            entity.EstimationSignatoryTitle = (dto.EstimationSignatoryTitle ?? string.Empty).Trim();
            entity.EstimationSignatoryPhone = (dto.EstimationSignatoryPhone ?? string.Empty).Trim();
            entity.EstimationSignatoryEmail = (dto.EstimationSignatoryEmail ?? string.Empty).Trim();

            entity.InvoiceIssuerName = (dto.InvoiceIssuerName ?? string.Empty).Trim();
            entity.InvoiceIssuerEmail = (dto.InvoiceIssuerEmail ?? string.Empty).Trim();

            entity.PrimaryBankName = (dto.PrimaryBankName ?? string.Empty).Trim();
            entity.PrimaryBankAccountTitle = (dto.PrimaryBankAccountTitle ?? string.Empty).Trim();
            entity.PrimaryBankIban = (dto.PrimaryBankIban ?? string.Empty).Trim();

            entity.SecondaryBankName = (dto.SecondaryBankName ?? string.Empty).Trim();
            entity.SecondaryBankAccountTitle = (dto.SecondaryBankAccountTitle ?? string.Empty).Trim();
            entity.SecondaryBankIban = (dto.SecondaryBankIban ?? string.Empty).Trim();

            entity.MonthlyReportEmails = (dto.MonthlyReportEmails ?? string.Empty).Trim();

            entity.CountryCode = string.IsNullOrWhiteSpace(dto.CountryCode)
                ? CountryProfileHelper.NormalizeCode(entity.CountryCode)
                : CountryProfileHelper.NormalizeCode(dto.CountryCode);
            var updProfile = CountryProfileHelper.Get(entity.CountryCode);
            entity.Currency = string.IsNullOrWhiteSpace(dto.Currency) ? updProfile.DefaultCurrency : dto.Currency.Trim().ToUpperInvariant();
            entity.TimeZone = string.IsNullOrWhiteSpace(dto.TimeZone) ? updProfile.DefaultTimeZone : dto.TimeZone.Trim();
            entity.DefaultGstPercent = dto.DefaultGstPercent;
            entity.DefaultProvincialTaxPercent = dto.DefaultProvincialTaxPercent;
            entity.DefaultIncomeTaxPercent = dto.DefaultIncomeTaxPercent;

            entity.QuotationPrefix = string.IsNullOrWhiteSpace(dto.QuotationPrefix) ? "QT" : dto.QuotationPrefix.Trim().TrimEnd('-');
            entity.InvoicePrefix = string.IsNullOrWhiteSpace(dto.InvoicePrefix) ? "INV-" : dto.InvoicePrefix.Trim();
            entity.EmployeePrefix = string.IsNullOrWhiteSpace(dto.EmployeePrefix) ? "EMP" : dto.EmployeePrefix.Trim();
            entity.ArfPrefix = string.IsNullOrWhiteSpace(dto.ArfPrefix) ? "ARF" : dto.ArfPrefix.Trim();
            entity.PoPrefix = string.IsNullOrWhiteSpace(dto.PoPrefix) ? "PO" : dto.PoPrefix.Trim().TrimEnd('-');
            entity.WorkOrderPrefix = string.IsNullOrWhiteSpace(dto.WorkOrderPrefix) ? "JOB" : dto.WorkOrderPrefix.Trim().TrimEnd('-');

            var nextRules = dto.WorkflowRules ?? new TenantWorkflowRulesDto();
            if (nextRules.AiGovernance == null && !string.IsNullOrWhiteSpace(entity.WorkflowRulesJson))
            {
                try
                {
                    var prevRules = JsonSerializer.Deserialize<TenantWorkflowRulesDto>(entity.WorkflowRulesJson, JsonOpts);
                    if (prevRules?.AiGovernance != null)
                        nextRules.AiGovernance = prevRules.AiGovernance;
                }
                catch
                {
                    // Ignore malformed legacy JSON
                }
            }
            entity.WorkflowRulesJson = JsonSerializer.Serialize(nextRules);

            var tenantRow = await _db.Tenants.FirstOrDefaultAsync(t => t.Id == tenantId);
            if (tenantRow != null && !string.Equals(tenantRow.CountryCode, entity.CountryCode, StringComparison.OrdinalIgnoreCase))
            {
                tenantRow.CountryCode = entity.CountryCode;
            }

            await _db.SaveChangesAsync();
            InvalidateCache(tenantId);

            var updated = MapToDto(entity);
            _cache.Set(CacheKey(tenantId), updated, CacheTtl);
            return updated;
        }

        private static TenantSettings BuildDefaultEntity(int tenantId, string companyName, string? countryCode = null)
        {
            var profile = CountryProfileHelper.Get(countryCode);
            var clean = string.IsNullOrWhiteSpace(companyName) ? "Company" : companyName.Trim();
            return new TenantSettings
            {
                TenantId = tenantId,
                LegalName = clean,
                DisplayName = clean,
                Tagline = "Engineering & Field Operations",
                CountryCode = profile.Code,
                Currency = profile.DefaultCurrency,
                TimeZone = profile.DefaultTimeZone,
                DefaultGstPercent = profile.DefaultPrimaryTaxPercent,
                DefaultProvincialTaxPercent = profile.DefaultSecondaryTaxPercent,
                DefaultIncomeTaxPercent = 0m,
                QuotationPrefix = "QT",
                InvoicePrefix = "INV-",
                EmployeePrefix = "EMP",
                ArfPrefix = "ARF",
                PoPrefix = "PO",
                WorkOrderPrefix = "JOB",
                UseLegacyStaticLetterhead = false,
                WorkflowRulesJson = "{}"
            };
        }

        private static TenantSettingsDto MapToDto(TenantSettings s)
        {
            TenantWorkflowRulesDto rules;
            try
            {
                rules = string.IsNullOrWhiteSpace(s.WorkflowRulesJson)
                    ? new TenantWorkflowRulesDto()
                    : (JsonSerializer.Deserialize<TenantWorkflowRulesDto>(s.WorkflowRulesJson, JsonOpts) ?? new TenantWorkflowRulesDto());
            }
            catch
            {
                rules = new TenantWorkflowRulesDto();
            }

            return new TenantSettingsDto
            {
                TenantId = s.TenantId,
                LegalName = s.LegalName,
                DisplayName = s.DisplayName,
                Tagline = s.Tagline,
                NtnNumber = s.NtnNumber,
                StrnNumber = s.StrnNumber,
                Phone = s.Phone,
                SecondaryPhone = s.SecondaryPhone,
                SupportEmail = s.SupportEmail,
                Website = s.Website,
                HeadOfficeAddress = s.HeadOfficeAddress,
                RegionalOfficesJson = s.RegionalOfficesJson,
                LogoUrl = s.LogoUrl,
                HeaderImageUrl = s.HeaderImageUrl,
                FooterImageUrl = s.FooterImageUrl,
                StampUrl = s.StampUrl,
                UseLegacyStaticLetterhead = s.UseLegacyStaticLetterhead,
                SignatoryName = s.SignatoryName,
                SignatoryTitle = s.SignatoryTitle,
                SignatoryPhone = s.SignatoryPhone,
                SignatoryEmail = s.SignatoryEmail,
                EstimationSignatoryName = s.EstimationSignatoryName,
                EstimationSignatoryTitle = s.EstimationSignatoryTitle,
                EstimationSignatoryPhone = s.EstimationSignatoryPhone,
                EstimationSignatoryEmail = s.EstimationSignatoryEmail,
                InvoiceIssuerName = s.InvoiceIssuerName,
                InvoiceIssuerEmail = s.InvoiceIssuerEmail,
                PrimaryBankName = s.PrimaryBankName,
                PrimaryBankAccountTitle = s.PrimaryBankAccountTitle,
                PrimaryBankIban = s.PrimaryBankIban,
                SecondaryBankName = s.SecondaryBankName,
                SecondaryBankAccountTitle = s.SecondaryBankAccountTitle,
                SecondaryBankIban = s.SecondaryBankIban,
                MonthlyReportEmails = s.MonthlyReportEmails,
                CountryCode = CountryProfileHelper.NormalizeCode(s.CountryCode),
                Currency = s.Currency,
                TimeZone = s.TimeZone,
                DefaultGstPercent = s.DefaultGstPercent,
                DefaultProvincialTaxPercent = s.DefaultProvincialTaxPercent,
                DefaultIncomeTaxPercent = s.DefaultIncomeTaxPercent,
                QuotationPrefix = s.QuotationPrefix,
                InvoicePrefix = s.InvoicePrefix,
                EmployeePrefix = s.EmployeePrefix,
                ArfPrefix = s.ArfPrefix,
                PoPrefix = s.PoPrefix,
                WorkOrderPrefix = s.WorkOrderPrefix,
                WorkflowRules = rules
            };
        }
    }
}
