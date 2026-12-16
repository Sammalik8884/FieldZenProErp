using System;

namespace FieldZenPro.Domain.Entities.Platform
{
    public class PlatformAuditLog
    {
        public int Id { get; set; }
        public string ActorEmail { get; set; } = string.Empty;
        public string Action { get; set; } = string.Empty;
        public int? TargetTenantId { get; set; }
        public string TargetCompanyName { get; set; } = string.Empty;
        public string DetailsJson { get; set; } = "{}";
        public string? IpAddress { get; set; }
        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    }
}
