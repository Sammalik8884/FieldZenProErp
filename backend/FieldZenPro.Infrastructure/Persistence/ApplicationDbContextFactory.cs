using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;
using FieldZenPro.Application.Interfaces;
using FieldZenPro.Infrastructure.Persistence;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace FieldZenPro.Infrastructure.Persistence
{
    public class DummyCurrentUserService : ICurrentUserService
    {
        public string UserId => "Migration-User";
        public string? Email => null;
        public int TenantId => 1;
        public string? Role => null;
        public IEnumerable<string> Roles => Enumerable.Empty<string>();
        int? ICurrentUserService.TenantId => TenantId;
        public Task<FieldZenPro.Domain.Entities.Tenant?> GetCurrentTenantAsync()
            => Task.FromResult<FieldZenPro.Domain.Entities.Tenant?>(null);
    }

    public class ApplicationDbContextFactory : IDesignTimeDbContextFactory<ApplicationDbContext>
    {
        public ApplicationDbContext CreateDbContext(string[] args)
        {
            var optionsBuilder = new DbContextOptionsBuilder<ApplicationDbContext>();

            // FZP_DESIGNTIME_CONNECTION lets developers/CI generate migrations without SQL Express (e.g. LocalDB).
            var designTimeConnection = Environment.GetEnvironmentVariable("FZP_DESIGNTIME_CONNECTION")
                ?? "Server=localhost\\SQLEXPRESS;Database=MyTechERP_DB;Trusted_Connection=True;TrustServerCertificate=True;";
            optionsBuilder.UseSqlServer(designTimeConnection);

            var dummyUserService = new DummyCurrentUserService();

            return new ApplicationDbContext(optionsBuilder.Options, dummyUserService);
        }
    }
}
