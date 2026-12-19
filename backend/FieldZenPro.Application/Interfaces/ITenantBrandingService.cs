using System.Threading.Tasks;
using FieldZenPro.Application.DTOs.Company;

namespace FieldZenPro.Application.Interfaces
{
    public interface ITenantBrandingService
    {
        Task<TenantSettingsDto> GetCurrentAsync();
        Task<TenantSettingsDto> GetForTenantAsync(int tenantId);
        Task<TenantSettingsDto> UpdateCurrentAsync(TenantSettingsDto dto);
        Task EnsureDefaultSettingsAsync(int tenantId, string companyName, string? countryCode = null);
        void InvalidateCache(int tenantId);
    }
}
