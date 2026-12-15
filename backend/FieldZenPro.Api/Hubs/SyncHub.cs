using Microsoft.AspNetCore.SignalR;

namespace FieldZenPro.Api.Hubs
{
    [Microsoft.AspNetCore.Authorization.Authorize]
    public class SyncHub : Hub
    {
        // No methods needed here as we only push from server to client
    }
}
