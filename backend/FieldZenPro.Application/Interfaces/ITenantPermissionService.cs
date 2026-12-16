using System.Collections.Generic;
using System.Threading.Tasks;
using FieldZenPro.Application.DTOs.Company;
using FieldZenPro.Domain.Entities;

namespace FieldZenPro.Application.Interfaces
{
    public interface ITenantPermissionService
    {
        Task<IReadOnlySet<string>> GetCurrentCapabilitiesAsync();
        Task<bool> HasCapabilityAsync(string capability);
        Task<IReadOnlySet<string>> GetCapabilitiesForUserAsync(int tenantId, string userId, IEnumerable<string> roles);

        Task<List<AppUser>> GetWorkflowRecipientsAsync(int tenantId, string stage);
        Task<List<string>> GetWorkflowEmailsAsync(int tenantId, string stage);
        Task<string?> ResolveQuotationApproverEmailAsync(int tenantId, string? submitterEmail);

        Task<RolePermissionMatrixDto> GetPermissionMatrixAsync(int tenantId);
        Task SetRoleCapabilityAsync(int tenantId, string roleName, string capability, bool isGranted);
        Task SetUserCapabilityAsync(int tenantId, string userId, string capability, bool isGranted);
        void InvalidateTenantPermissions(int tenantId);
    }
}
