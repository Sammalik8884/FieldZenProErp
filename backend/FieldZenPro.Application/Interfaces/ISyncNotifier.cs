using System.Collections.Generic;
using System.Threading.Tasks;

namespace FieldZenPro.Application.Interfaces
{
    public interface ISyncNotifier
    {
        Task NotifySyncCompletedAsync(string entityType, List<int> affectedServerIds);
    }
}
