using System;

namespace FieldZenPro.Domain.Entities.Platform
{
    public class PlatformAdminSecurity
    {
        public int Id { get; set; }
        public string Email { get; set; } = string.Empty;
        public string ProtectedTotpSecret { get; set; } = string.Empty;
        public DateTime? TotpConfirmedAt { get; set; }
        public string RecoveryCodeHashesJson { get; set; } = "[]";
        public int FailedAttempts { get; set; }
        public DateTime? LockoutUntil { get; set; }
        public DateTime? LastLoginAt { get; set; }
        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    }
}
