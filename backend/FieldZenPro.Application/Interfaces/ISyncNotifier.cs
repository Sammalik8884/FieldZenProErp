using System.Collections.Generic;
using System.Threading.Tasks;

namespace FieldZenPro.Application.Interfaces
{
    public interface ISyncNotifier
    {
        /// <summary>Tells every connected user of the CURRENT company that records changed. Never crosses companies.</summary>
        Task NotifySyncCompletedAsync(string entityType, List<int> affectedServerIds);

        /// <summary>Pushes an event to one user (all of that user's open tabs/devices).</summary>
        Task NotifyUserAsync(string userId, string eventName, object? payload = null);
    }
}
