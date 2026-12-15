using FieldZenPro.Application.DTOs;
using FieldZenPro.Application.DTOs.CRM;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace FieldZenPro.Application.Interfaces
{
    public interface IAuthService
    {
        Task<string> RegisterAsync(RegisterRequest request);
        Task<AuthResponse> LoginAsync(LoginRequest request);
        Task<string> CreateUserAsync(CreateUserRequest request, string currentAdminTenantId);
        Task<AuthResponse> LoginStepTwoAsync(string tempToken, int tenantId);
        Task<AuthResponse> RefreshAsync(string refreshToken);
        Task LogoutAsync(Guid? sessionId, string? refreshToken);
        Task<string> GeneratePasswordResetTokenAsync(string email);
        Task<(bool Success, string[] Errors)> ResetPasswordAsync(ResetPasswordDto dto);
        Task<IEnumerable<object>> GetUsersByTenantAsync(int tenantId);
        Task<IEnumerable<string>> GetRolesAsync();
        Task<string> UpdateUserAsync(string userId, UpdateUserRequest request, string tenantId);
        Task<string> DeleteUserAsync(string userId, string tenantId);
    }
}
