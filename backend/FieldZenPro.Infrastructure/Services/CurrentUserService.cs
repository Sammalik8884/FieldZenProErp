using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Domain.Entities;
using FieldZenPro.Infrastructure.Persistence;
using System.Security.Claims;

namespace FieldZenPro.Infrastructure.Services
{
    public class CurrentUserService : ICurrentUserService
    {
        private readonly IHttpContextAccessor _httpContextAccessor;
        private readonly IServiceScopeFactory _scopeFactory;
        private readonly ITenantScope _tenantScope;

        public CurrentUserService(IHttpContextAccessor httpContextAccessor, IServiceScopeFactory scopeFactory, ITenantScope tenantScope)
        {
            _httpContextAccessor = httpContextAccessor;
            _scopeFactory = scopeFactory;
            _tenantScope = tenantScope;
        }

        public string? UserId => _httpContextAccessor.HttpContext?.User?.FindFirstValue(ClaimTypes.NameIdentifier);

        public string? Email => _httpContextAccessor.HttpContext?.User?.FindFirstValue(ClaimTypes.Email);

        public string? Role => _httpContextAccessor.HttpContext?.User?.FindFirstValue(ClaimTypes.Role);

        public IEnumerable<string> Roles => 
            _httpContextAccessor.HttpContext?.User?.Claims
                .Where(c => c.Type == ClaimTypes.Role)
                .Select(c => c.Value)
            ?? Enumerable.Empty<string>();

        public int? TenantId
        {
            get
            {
                // Inside an HTTP request ONLY the signed-in user's claim counts. Outside one (background jobs) the ambient scope applies.
                if (_httpContextAccessor.HttpContext == null) return _tenantScope.CurrentTenantId;
                var claim = _httpContextAccessor.HttpContext.User?.FindFirst("TenantId")?.Value;
                if (!string.IsNullOrEmpty(claim) && int.TryParse(claim, out int result))
                {
                    return result;
                }
                // No tenant claim (e.g. an HMAC-verified webhook): only an explicit ITenantScope.Begin(...) may supply the company.
                return _tenantScope.CurrentTenantId;
            }
        }

        public async Task<Tenant?> GetCurrentTenantAsync()
        {
            if (TenantId == null) return null;
            // Use a new scope to avoid circular dependency with DbContext
            using var scope = _scopeFactory.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            return await db.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == TenantId.Value);
        }
    }
}