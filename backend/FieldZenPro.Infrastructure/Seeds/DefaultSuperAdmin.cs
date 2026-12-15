using Microsoft.AspNetCore.Identity;
using FieldZenPro.Domain.Entities;
using System.Threading.Tasks;

namespace FieldZenPro.Infrastructure.Seeds
{
    /// <summary>
    /// Intentionally a no-op. The platform no longer seeds a well-known default administrator account
    /// (admin@mytecherp.com / Password@123). Platform owners are configured via Platform:OwnerEmails
    /// and sign in with their own company login.
    /// </summary>
    public static class DefaultSuperAdmin
    {
        public static Task SeedAsync(UserManager<AppUser> userManager, RoleManager<IdentityRole> roleManager)
            => Task.CompletedTask;
    }
}
