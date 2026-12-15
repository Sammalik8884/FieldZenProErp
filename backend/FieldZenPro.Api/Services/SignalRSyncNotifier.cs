using Microsoft.AspNetCore.SignalR;
using FieldZenPro.Api.Hubs;
using FieldZenPro.Application.Interfaces;
using System.Collections.Generic;
using System.Threading.Tasks;

namespace FieldZenPro.Api.Services
{
    public class SignalRSyncNotifier : ISyncNotifier
    {
        private readonly IHubContext<SyncHub> _hubContext;
        private readonly ICurrentUserService _currentUser;

        public SignalRSyncNotifier(IHubContext<SyncHub> hubContext, ICurrentUserService currentUser)
        {
            _hubContext = hubContext;
            _currentUser = currentUser;
        }

        public async Task NotifySyncCompletedAsync(string entityType, List<int> affectedServerIds)
        {
            var tenantId = _currentUser.TenantId;
            if (tenantId is not > 0) return; // never broadcast without a company
            await _hubContext.Clients.Group(SyncHub.TenantGroup(tenantId.Value))
                .SendAsync("SyncCompleted", entityType, affectedServerIds);
        }

        public async Task NotifyUserAsync(string userId, string eventName, object? payload = null)
        {
            if (string.IsNullOrWhiteSpace(userId)) return;
            await _hubContext.Clients.Group(SyncHub.UserGroup(userId)).SendAsync(eventName, payload);
        }
    }
}
