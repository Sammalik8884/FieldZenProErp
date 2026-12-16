using System.Threading;
using System.Threading.Tasks;

namespace FieldZenPro.Application.Interfaces
{
    public interface ITenantPurgeService
    {
        Task PurgeTenantAsync(int tenantId, CancellationToken cancellationToken = default);
    }
}
