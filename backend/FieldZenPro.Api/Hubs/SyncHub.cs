using Microsoft.AspNetCore.SignalR;
using System.Security.Claims;

namespace FieldZenPro.Api.Hubs
{
    [Microsoft.AspNetCore.Authorization.Authorize]
    public class SyncHub : Hub
    {
        public static string TenantGroup(int tenantId) => $"tenant-{tenantId}";
        public static string UserGroup(string userId) => $"user-{userId}";

        // Clients only receive pushes for their own company / their own user. Nothing is ever sent to "All".
        public override async Task OnConnectedAsync()
        {
            var tenantClaim = Context.User?.FindFirst("TenantId")?.Value;
            var userId = Context.User?.FindFirstValue(ClaimTypes.NameIdentifier);

            if (!int.TryParse(tenantClaim, out var tenantId) || tenantId <= 0 || string.IsNullOrEmpty(userId))
            {
                Context.Abort();
                return;
            }

            await Groups.AddToGroupAsync(Context.ConnectionId, TenantGroup(tenantId));
            await Groups.AddToGroupAsync(Context.ConnectionId, UserGroup(userId));
            await base.OnConnectedAsync();
        }
    }
}
